//! Значок возле часов и его меню.
use crate::app::{change_settings, radio, settings, text};
use crate::settings::MODELS;
use crate::windows_ui::{open_settings, show_radio, toggle_radio};
use serde_json::json;
use tauri::menu::{CheckMenuItemBuilder, Menu, MenuBuilder, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{image::Image, AppHandle, Manager, Wry};

const ID: &str = "radio";
const ICON: &[u8] = if cfg!(target_os = "macos") { include_bytes!("../icons/tray@2x.png") } else { include_bytes!("../icons/tray@2x.png") };

fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let chosen = settings(app).model;
    let mut models = SubmenuBuilder::new(app, text(app, "model"));
    for id in MODELS {
        models = models.item(&CheckMenuItemBuilder::with_id(format!("model:{id}"), text(app, &format!("model.{id}"))).checked(id == chosen).build(app)?);
    }
    MenuBuilder::new(app)
        .text("show", text(app, "trayShow"))
        .text("hide", text(app, "trayHide"))
        .item(&models.build()?)
        .text("settings", text(app, "settings"))
        .separator()
        .text("quit", text(app, "quit"))
        .build()
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    TrayIconBuilder::with_id(ID)
        .icon(Image::from_bytes(ICON)?)
        .menu(&menu(app)?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_radio(app),
            "hide" => { app.get_webview_window("main").map(|w| w.hide()); }
            "settings" => {
                // Окно нельзя создавать прямо из обработчика: на Windows всё встанет
                let app = app.clone();
                std::thread::spawn(move || open_settings(&app));
            }
            "quit" => app.exit(0),
            other => {
                if let Some(model) = other.strip_prefix("model:") {
                    change_settings(app, &json!({ "model": model }));
                    draw_menu(app); // клик по уже выбранной модели снял бы с неё галочку
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                toggle_radio(tray.app_handle());
            }
        })
        .build(app)?;
    update_hint(app);
    Ok(())
}

pub fn draw_menu(app: &AppHandle) {
    if let (Some(tray), Ok(menu)) = (app.tray_by_id(ID), menu(app)) {
        let _ = tray.set_menu(Some(menu));
    }
}

/// Подсказка при наведении: что сейчас играет
pub fn update_hint(app: &AppHandle) {
    let track = radio(app).sessions.iter().find(|s| s.playing).cloned();
    let hint = match track {
        Some(s) if s.artist.is_empty() => s.title,
        Some(s) => format!("{} · {}", s.title, s.artist),
        None => text(app, "traySilent"),
    };
    if let Some(tray) = app.tray_by_id(ID) {
        let _ = tray.set_tooltip(Some(hint.chars().take(120).collect::<String>()));
    }
}
