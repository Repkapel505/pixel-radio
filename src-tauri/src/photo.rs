//! Фото на память: картинку рисует окно, здесь она ложится в «Изображения» и в буфер обмена.
use crate::store::own_folder;
use base64::Engine;
use std::path::PathBuf;
use tauri::{image::Image, AppHandle, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

const MAX: usize = 8_000_000;

fn folder(app: &AppHandle) -> Option<PathBuf> {
    match own_folder() {
        Some(dir) => Some(dir.join("photos")),
        None => app.path().picture_dir().ok().map(|dir| dir.join("PS1 Style Radio")),
    }
}

/// Возвращает, что получилось: "both", "file", "clipboard" или "none"
pub fn save(app: &AppHandle, data: &str) -> &'static str {
    let bytes = data.strip_prefix("data:image/png;base64,").filter(|d| d.len() < MAX).and_then(|d| base64::engine::general_purpose::STANDARD.decode(d).ok());
    let Some((bytes, image)) = bytes.and_then(|b| Image::from_bytes(&b).ok().map(Image::to_owned).map(|image| (b, image))) else { return "none" };
    let name = format!("radio {}.png", chrono::Local::now().format("%Y-%m-%d %H-%M-%S"));
    let filed = folder(app).is_some_and(|dir| std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(dir.join(name), bytes)).is_ok());
    // Проверки со своей папкой чужой буфер не трогают
    let copied = (own_folder().is_none() || std::env::var_os("PIXEL_RADIO_CLIPBOARD").is_some()) && app.clipboard().write_image(&image).is_ok();
    match (filed, copied) {
        (true, true) => "both",
        (true, false) => "file",
        (false, true) => "clipboard",
        (false, false) => "none",
    }
}
