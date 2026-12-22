//! Горячие клавиши, которые работают из любой программы.
use crate::app::{radio, settings};
use crate::windows_ui::toggle_radio;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

/// Номер нажатия: по нему видно, держат ли клавишу до сих пор
#[derive(Default)]
pub struct Held(AtomicU32);

fn pressed(app: &AppHandle, action: &str) {
    let press = app.state::<Held>().0.fetch_add(1, Ordering::Relaxed) + 1;
    if action == "show" {
        return toggle_radio(app);
    }
    let _ = app.emit_to("main", "hotkey", action);
    if !matches!(action, "louder" | "quieter") {
        return;
    }
    // Громкость при удержании едет дальше
    let (app, action) = (app.clone(), action.to_string());
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(400));
        for _ in 0..40 {
            if app.state::<Held>().0.load(Ordering::Relaxed) != press {
                break;
            }
            let _ = app.emit_to("main", "hotkey", &action);
            std::thread::sleep(Duration::from_millis(80));
        }
    });
}

pub fn silence(app: &AppHandle) {
    let _ = app.global_shortcut().unregister_all();
}

/// Подключает сочетания заново и запоминает те, что уже заняла другая программа
pub fn register(app: &AppHandle) {
    silence(app);
    let mut busy = Vec::new();
    for (action, keys) in settings(app).hotkeys.into_iter().filter(|(_, keys)| !keys.is_empty()) {
        let result = app.global_shortcut().on_shortcut(keys.as_str(), move |app, _, event| match event.state() {
            ShortcutState::Pressed => pressed(app, &action),
            ShortcutState::Released => { app.state::<Held>().0.fetch_add(1, Ordering::Relaxed); }
        });
        if result.is_err() {
            busy.push(keys);
        }
    }
    if !busy.is_empty() {
        eprintln!("Клавиши не подключились: {}", busy.join(", "));
    }
    radio(app).busy_keys = busy;
}

#[cfg(test)]
mod tests {
    use std::str::FromStr;
    use tauri_plugin_global_shortcut::Shortcut;

    #[test]
    fn understands_everything_the_settings_window_can_write() {
        let usual = crate::settings::Settings::clean(&serde_json::json!({}));
        let keys = ["A", "7", "F9", "Space", "Home", "End", "PageUp", "PageDown", "Insert", "Delete", "Up", "Down", "Left", "Right", "=", "-", ",", ".", "/", ";", "[", "]", "\\", "`"];
        for keys in usual.hotkeys.into_values().chain(keys.iter().map(|k| format!("Control+Alt+Shift+Super+{k}"))) {
            assert!(Shortcut::from_str(&keys).is_ok(), "{keys}");
        }
    }
}
