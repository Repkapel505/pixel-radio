//! Всё, что окну разрешено просить у программы. Список тот же, что в ui/bridge.js.
use crate::app::{self, now, radio, save_progress};
use crate::media::{Command, Repeat};
use crate::progress::ITEMS;
use crate::windows_ui::{self, Mouse};
use crate::{hotkeys, lang, wallpaper};
use serde_json::{json, Value};
use std::sync::atomic::Ordering;
use tauri::{ipc::Invoke, AppHandle, Manager, Wry};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

// Команды помечены async, чтобы не занимать главный поток: на нём живут сами окна

#[tauri::command(async)]
fn init(app: AppHandle) -> Value {
    let r = radio(&app);
    json!({
        "sessions": r.sessions,
        "wallpaper": r.wallpaper,
        "covers": r.covers,
        "settings": r.settings,
        "language": r.language,
        "texts": lang::texts(r.language),
        "platform": app::platform(),
        "items": *ITEMS,
        "progress": r.progress.view(&[]),
        "busyKeys": r.busy_keys,
        "sleep": r.sleep.minutes_left(now()),
        "mini": r.mini,
        "update": r.update,
        "visible": windows_ui::is_visible(&app),
    })
}

#[tauri::command(async)]
fn command(app: AppHandle, name: String, id: String) {
    if !radio(&app).sessions.iter().any(|s| s.id == id) {
        return;
    }
    let command = match name.as_str() {
        "toggle" => Command::Toggle(id),
        "next" => Command::Next(id),
        "prev" => Command::Prev(id),
        "shuffle:on" => Command::Shuffle(id, true),
        "shuffle:off" => Command::Shuffle(id, false),
        "repeat:off" => Command::Repeat(id, Repeat::Off),
        "repeat:list" => Command::Repeat(id, Repeat::List),
        "repeat:track" => Command::Repeat(id, Repeat::Track),
        _ => return,
    };
    app::send(&app, command);
}

#[tauri::command(async)]
fn volume(app: AppHandle, level: f64, id: String) {
    {
        let mut r = radio(&app);
        if !r.sessions.iter().any(|s| s.id == id) || !(0.0..=1.0).contains(&level) {
            return;
        }
        r.sleep.touched();
    }
    app::send(&app, Command::Volume(id, level));
}

#[tauri::command(async)]
fn sleep(app: AppHandle, minutes: f64) {
    if !(0.0..=600.0).contains(&minutes) {
        return;
    }
    let restore = radio(&app).sleep.set(minutes, now());
    if let Some(command) = restore {
        app::send(&app, command);
    }
    app::show_sleep(&app);
}

#[tauri::command(async)]
fn journal(app: AppHandle) -> Value {
    radio(&app).journal.view(now())
}

#[tauri::command(async)]
fn copy(app: AppHandle, text: String) {
    let _ = app.clipboard().write_text(text.chars().take(500).collect::<String>());
}

#[tauri::command(async)]
fn photo(app: AppHandle, data: String) -> &'static str {
    let saved = crate::photo::save(&app, &data);
    if saved != "none" {
        app::act(&app, "photos");
    }
    saved
}

/// Окно сообщает только о том, что видно ему одному. Фото, сон и прятки программа считает сама
#[tauri::command(async)]
fn act(app: AppHandle, what: String) {
    if matches!(what.as_str(), "repairs" | "turns" | "stares") || what.starts_with("model:") || what.starts_with("wreck:") {
        app::act(&app, &what);
    }
}

#[tauri::command(async)]
fn signal(app: AppHandle) {
    let fresh = radio(&app).progress.catch_signal();
    app::reward(&app, &fresh);
    save_progress(&app);
}

#[tauri::command(async)]
fn wear(app: AppHandle, id: String) {
    radio(&app).progress.toggle(&id);
    save_progress(&app);
    app::reward(&app, &[]);
}

#[tauri::command(async)]
fn open(app: AppHandle, source: String) {
    let link = match source.as_str() {
        "update" => crate::updates::PAGE,
        "spotify" => "spotify:",
        "browser" if cfg!(target_os = "macos") => "music://",
        "browser" => "https://soundcloud.com/discover",
        _ => return,
    };
    let _ = app.opener().open_url(link, None::<&str>);
}

#[tauri::command(async)]
fn set_mini(app: AppHandle, on: bool) -> tauri::Result<()> {
    windows_ui::set_mini(&app, on)
}

/// Радио взяли мышкой или отпустили
#[tauri::command(async)]
fn hold(app: AppHandle, on: bool) {
    app.state::<Mouse>().holding.store(on, Ordering::Relaxed);
}

#[tauri::command(async)]
fn toggle_pin(app: AppHandle) -> bool {
    let on = !app::settings(&app).always_on_top;
    app::change_settings(&app, &json!({ "alwaysOnTop": on }));
    on
}

#[tauri::command(async)]
fn hide(app: AppHandle) {
    windows_ui::hide_radio(&app);
}

#[tauri::command(async)]
fn quit(app: AppHandle) {
    app.exit(0);
}

#[tauri::command(async)]
fn open_settings(app: AppHandle) -> tauri::Result<()> {
    windows_ui::open_settings(&app)
}

#[tauri::command(async)]
fn settings(app: AppHandle) -> Value {
    app::view_settings(&app)
}

#[tauri::command(async)]
fn change_settings(app: AppHandle, patch: Value) -> Value {
    app::change_settings(&app, &patch);
    app::view_settings(&app)
}

#[tauri::command(async)]
fn pause_hotkeys(app: AppHandle, paused: bool) -> Value {
    if paused { hotkeys::silence(&app) } else { hotkeys::register(&app) }
    app::view_settings(&app)
}

#[tauri::command(async)]
fn pick_folder(app: AppHandle) -> Value {
    let mut dialog = app.dialog().file().set_title(app::text(&app, "pickTitle"));
    if let Some(folder) = wallpaper::folder(&app) {
        dialog = dialog.set_directory(folder);
    }
    if let Some(window) = app.get_webview_window("settings") {
        dialog = dialog.set_parent(&window);
    }
    if let Some(folder) = dialog.blocking_pick_folder().and_then(|f| f.into_path().ok()) {
        if folder.join("config.json").exists() {
            app::change_settings(&app, &json!({ "wallpaperEnginePath": folder }));
        } else {
            app.dialog().message(app::text(&app, "pickWrongDetail")).title(app::text(&app, "pickWrong")).kind(MessageDialogKind::Warning).blocking_show();
        }
    }
    app::view_settings(&app)
}

pub fn all() -> impl Fn(Invoke<Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        init, command, volume, sleep, journal, copy, photo, act, signal, wear, open, set_mini, hold, toggle_pin, hide, quit, open_settings, settings,
        change_settings, pause_hotkeys, pick_folder
    ]
}
