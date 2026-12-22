//! Общее состояние радио и всё, что меняет его со временем: музыка, обои, часы.
use crate::media::{Command, Media, Repeat, Session};
use crate::{audio, commands, hotkeys, journal::Journal, lang, only_one::OnlyOne, progress::Progress, settings::Settings, shy::{Move, Shy}, sleep::Sleep, store::Store, tray, updates, wallpaper, windows_ui};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, RunEvent};

pub struct Radio {
    pub settings: Settings,
    pub language: &'static str,
    pub sessions: Vec<Session>,
    pub covers: HashMap<String, Option<String>>,
    pub wallpaper: Option<wallpaper::Wallpaper>,
    pub progress: Progress,
    pub journal: Journal,
    pub sleep: Sleep,
    pub sleep_shown: i64,
    pub busy_keys: Vec<String>,
    pub mini: bool,
    pub shy: Shy,
    pub update: Option<String>, // вышла версия новее нашей
    only_one: OnlyOne,
}

/// Замок держим коротко: взяли, поменяли, отпустили. Окна и другие замки трогаем уже после
pub struct Shared(Mutex<Radio>);
pub struct Player(pub Mutex<Media>);

pub fn radio(app: &AppHandle) -> MutexGuard<'_, Radio> {
    app.state::<Shared>().inner().0.lock().unwrap()
}

pub fn settings(app: &AppHandle) -> Settings {
    radio(app).settings.clone()
}

pub fn text(app: &AppHandle, key: &str) -> String {
    lang::text(radio(app).language, key)
}

pub fn send(app: &AppHandle, command: Command) {
    app.state::<Player>().0.lock().unwrap().send(command);
}

pub fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

// ---------- Музыка и обои ----------
pub fn on_sessions(app: &AppHandle, sessions: Vec<Session>) {
    let fresh = {
        let mut r = radio(app);
        r.sessions = sessions.clone();
        // Диджей на паузе ещё не договорил, поэтому про него пока ничего не знаем
        let spotify = sessions.iter().find(|s| s.id.to_lowercase().contains("spotify") && (s.playing || !s.dj));
        r.progress.hear_dj(spotify.map(|s| s.dj))
    };
    let _ = app.emit("sessions", &sessions);
    if !fresh.is_empty() {
        reward(app, &fresh);
    }
    keep_one(app);
    tray::update_hint(app);
}

/// Один источник за раз: лишних ставим на паузу
fn keep_one(app: &AppHandle) {
    let extra = {
        let mut r = radio(app);
        let Radio { only_one, sessions, settings, .. } = &mut *r;
        only_one.check(sessions, settings.only_one)
    };
    for id in extra {
        send(app, Command::Pause(id));
    }
}

pub fn on_cover(app: &AppHandle, id: &str, image: Option<String>) {
    radio(app).covers.insert(id.to_string(), image.clone());
    let _ = app.emit("cover", json!({ "id": id, "image": image }));
}

#[cfg(windows)]
pub fn on_engine(app: &AppHandle, runs: bool) {
    wallpaper::engine_runs(app, runs);
}

pub fn on_wallpaper(app: &AppHandle, next: Option<wallpaper::Wallpaper>) {
    let fresh = {
        let mut r = radio(app);
        r.wallpaper = next.clone();
        next.as_ref().map(|w| r.progress.see_wallpaper(&w.key))
    };
    let _ = app.emit("wallpaper", &next);
    if let Some(fresh) = fresh {
        reward(app, &fresh);
    }
}

// ---------- Инвентарь ----------
pub fn save_progress(app: &AppHandle) {
    app.state::<Store>().save("progress.json", &radio(app).progress.data);
}

pub fn reward(app: &AppHandle, fresh: &[String]) {
    if !fresh.is_empty() {
        save_progress(app);
    }
    let view = radio(app).progress.view(fresh);
    let _ = app.emit("progress", view);
}

/// С радио что-то сделали: за это тоже дают предметы
pub fn act(app: &AppHandle, what: &str) {
    let fresh = radio(app).progress.act(what);
    reward(app, &fresh);
}

fn count_listening(app: &AppHandle, elapsed: f64) {
    let fresh = {
        let mut r = radio(app);
        let Some(track) = r.sessions.iter().find(|s| s.playing).cloned() else { return };
        let night = r.settings.night;
        let before = r.progress.data.tracks;
        r.progress.tune(track.shuffle == Some(true), (track.repeat == Some(Repeat::Track)).then_some(track.duration));
        let fresh = r.progress.listen(&format!("{}|{}", track.title, track.artist), elapsed, night, chrono::Local::now());
        if r.progress.data.tracks > before {
            r.journal.add(&track.title, &track.artist, now());
            app.state::<Store>().save("journal.json", &r.journal.entries);
        }
        fresh
    };
    reward(app, &fresh);
}

// ---------- Таймер сна ----------
pub fn show_sleep(app: &AppHandle) {
    let minutes = {
        let mut r = radio(app);
        let minutes = r.sleep.minutes_left(now());
        if minutes == r.sleep_shown {
            return;
        }
        r.sleep_shown = minutes;
        minutes
    };
    let _ = app.emit("sleep", minutes);
}

/// Уступаем экран игре и возвращаемся после неё
fn step_aside(app: &AppHandle) {
    let (busy, visible) = (windows_ui::screen_is_busy(app), windows_ui::is_visible(app));
    let step = {
        let mut r = radio(app);
        let enabled = r.settings.hide_in_games;
        r.shy.tick(busy, visible, enabled)
    };
    match step {
        Some(Move::Hide) => {
            windows_ui::put_away(app);
            act(app, "hides");
        }
        Some(Move::Show) => windows_ui::bring_back(app),
        None => {}
    }
}

/// Раз в секунду таймер сна и место окна, раз в 5 секунд счёт музыки, раз в минуту сохранение
fn start_clock(app: AppHandle) {
    std::thread::spawn(move || {
        let mut counted = Instant::now();
        for second in 1u64.. {
            std::thread::sleep(Duration::from_secs(1));
            let commands = {
                let mut r = radio(&app);
                let playing = r.sessions.iter().find(|s| s.playing).cloned();
                r.sleep.tick(playing.as_ref(), now())
            };
            if commands.iter().any(|command| matches!(command, Command::Pause(_))) {
                act(&app, "naps");
            }
            commands.into_iter().for_each(|command| send(&app, command));
            show_sleep(&app);
            step_aside(&app);
            if windows_ui::is_visible(&app) {
                windows_ui::remember_top(&app);
            }
            windows_ui::save_place(&app, false);
            if second % 5 == 0 {
                count_listening(&app, counted.elapsed().as_secs_f64());
                counted = Instant::now();
            }
            if second % 60 == 0 {
                save_progress(&app);
            }
        }
    });
}

/// 30 раз в секунду: громкость полос для анимации и проверка, над чем мышь
fn start_frames(app: AppHandle, heard: audio::Heard) {
    std::thread::spawn(move || {
        let mut quiet = true;
        loop {
            std::thread::sleep(Duration::from_millis(33));
            if !windows_ui::is_visible(&app) {
                std::thread::sleep(Duration::from_millis(200));
                continue;
            }
            windows_ui::let_clicks_through(&app);
            // На паузе радио не качается, и гонять громкость в окно незачем
            let playing = radio(&app).sessions.iter().any(|s| s.playing);
            if playing || !quiet {
                let _ = app.emit_to("main", "levels", if playing { audio::levels(&heard) } else { None });
            }
            quiet = !playing;
        }
    });
}

// ---------- Настройки ----------
pub fn view_settings(app: &AppHandle) -> Value {
    use tauri_plugin_autostart::ManagerExt;
    let folder = wallpaper::folder(app);
    let packaged = !cfg!(debug_assertions);
    let login = packaged && app.autolaunch().is_enabled().unwrap_or(false);
    let r = radio(app);
    json!({
        "settings": r.settings,
        "language": r.language,
        "texts": lang::texts(r.language),
        "models": crate::settings::MODELS,
        "busyKeys": r.busy_keys,
        "platform": platform(),
        "engineFolder": folder,
        "wallpaper": r.wallpaper,
        "packaged": packaged,
        "login": login,
        "version": env!("CARGO_PKG_VERSION"),
        "update": r.update,
    })
}

pub fn platform() -> &'static str {
    if cfg!(target_os = "macos") { "darwin" } else { "win32" }
}

pub fn change_settings(app: &AppHandle, patch: &Value) {
    use tauri_plugin_autostart::ManagerExt;
    if let (Some(login), false) = (patch.get("login").and_then(Value::as_bool), cfg!(debug_assertions)) {
        let auto = app.autolaunch();
        if let Err(error) = if login { auto.enable() } else { auto.disable() } {
            eprintln!("Автозапуск не переключился: {error}");
        }
    }
    let (old, new) = {
        let mut r = radio(app);
        let new = r.settings.patched(patch);
        (std::mem::replace(&mut r.settings, new.clone()), new)
    };
    app.state::<Store>().save("settings.json", &new);
    if old.hotkeys != new.hotkeys {
        hotkeys::register(app);
    }
    if old.always_on_top != new.always_on_top {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_always_on_top(new.always_on_top);
        }
    }
    if old.model != new.model {
        tray::draw_menu(app);
    }
    if old.language != new.language {
        change_language(app, &new.language);
    }
    let copy = app.clone();
    std::thread::spawn(move || wallpaper::update(&copy));
    keep_one(app);
    let _ = app.emit("settings", &new);
}

/// Проще загрузить окна заново, чем переписывать каждую надпись: всё состояние хранится здесь
fn change_language(app: &AppHandle, chosen: &str) {
    let next = lang::pick(chosen, sys_locale::get_locale().as_deref());
    if std::mem::replace(&mut radio(app).language, next) == next {
        return;
    }
    tray::draw_menu(app);
    tray::update_hint(app);
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(100)); // сначала уйдёт ответ окну настроек
        for window in app.webview_windows().values() {
            let _ = window.eval("location.reload()");
        }
    });
}

// ---------- Запуск ----------
fn finish(app: &AppHandle) {
    windows_ui::save_place(app, true);
    save_progress(app);
    let last = radio(app).sleep.stop();
    if let Some(command) = last {
        send(app, command);
    }
    app.state::<Player>().0.lock().unwrap().stop();
}

pub fn run() {
    let mut builder = tauri::Builder::default();
    // Повторный клик по ярлыку достаёт спрятанное радио. Для проверок со своей папкой можно запустить второе
    if crate::store::own_folder().is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _dir| windows_ui::show_radio(app)));
    }
    builder
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(commands::all())
        .setup(|app| {
            let app = app.handle().clone();
            #[cfg(target_os = "macos")]
            let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory); // живём у часов, а не в доке
            let store = Store::new(app.path().data_dir()?);
            let settings = Settings::clean(&store.load("settings.json"));
            let place: windows_ui::Place = store.load("window.json");
            app.manage(Shared(Mutex::new(Radio {
                language: lang::pick(&settings.language, sys_locale::get_locale().as_deref()),
                settings,
                sessions: Vec::new(),
                covers: HashMap::new(),
                wallpaper: None,
                progress: Progress::new(store.load("progress.json")),
                journal: Journal { entries: store.load("journal.json") },
                sleep: Sleep::default(),
                sleep_shown: 0,
                busy_keys: Vec::new(),
                mini: place.mini,
                shy: Shy::default(),
                update: None,
                only_one: OnlyOne::default(),
            })));
            app.manage(store);
            app.manage(wallpaper::Watcher::default());
            app.manage(windows_ui::Mouse::default());
            app.manage(hotkeys::Held::default());
            app.manage(Player(Mutex::new(Media::start(app.clone()))));
            hotkeys::register(&app);
            tray::create(&app)?;
            windows_ui::open_radio(&app, &place)?;
            wallpaper::start(app.clone());
            start_clock(app.clone());
            updates::start(app.clone());
            crate::check::start(&app);
            start_frames(app, audio::start());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("радио не собралось")
        .run(|app, event| match event {
            // Радио закрыли: настройкам жить незачем
            RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } if label == "main" => app.exit(0),
            RunEvent::Exit => finish(app),
            _ => {}
        });
}
