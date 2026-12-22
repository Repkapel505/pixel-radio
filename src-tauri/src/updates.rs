//! Новая версия: при запуске и раз в сутки спрашивает у GitHub номер последнего релиза. Сама ничего не скачивает и не ставит.
use crate::app::{radio, settings};
use crate::store::own_folder;
use std::process::Command;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub const PAGE: &str = "https://github.com/Repkapel505/ps1-style-radio/releases/latest";
const ASK: &str = "https://api.github.com/repos/Repkapel505/ps1-style-radio/releases/latest";
const DAY: u32 = 24 * 60;

fn numbers(version: &str) -> Option<[u32; 3]> {
    let parts: Vec<u32> = version.trim_start_matches('v').split('.').map(|part| part.parse().ok()).collect::<Option<_>>()?;
    parts.try_into().ok()
}

/// Номер новой версии, если она правда новее нашей
fn newer(answer: &[u8], own: &str) -> Option<String> {
    let release: serde_json::Value = serde_json::from_slice(answer).ok()?;
    let version = release.get("tag_name")?.as_str()?.trim_start_matches('v');
    (numbers(version)? > numbers(own)?).then(|| version.to_string())
}

// curl есть и в Windows 10, и в macOS: своя библиотека ради одного запроса в день не нужна
fn fetch(link: &str) -> Option<Vec<u8>> {
    #[cfg(windows)]
    let mut curl = {
        use std::os::windows::process::CommandExt;
        let mut curl = Command::new(std::path::Path::new(&std::env::var_os("SystemRoot")?).join("System32\\curl.exe"));
        curl.creation_flags(0x0800_0000); // без чёрного окна консоли
        curl
    };
    #[cfg(not(windows))]
    let mut curl = Command::new("/usr/bin/curl");
    let out = curl.args(["-sfL", "--max-time", "15", "--max-filesize", "1000000", "-A", "ps1-style-radio", "--", link]).output().ok()?;
    out.status.success().then_some(out.stdout)
}

pub fn start(app: AppHandle) {
    // В проверках со своей папкой в интернет не ходим, адрес можно подставить
    let link = match own_folder() {
        None => ASK.to_string(),
        Some(_) => match std::env::var("PIXEL_RADIO_RELEASES") {
            Ok(link) => link,
            Err(_) => return,
        },
    };
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(5)); // сначала пусть радио спокойно появится
        let mut waited = DAY;
        loop {
            // Выключенную проверку могут включить в любой момент, поэтому заглядываем раз в минуту
            if waited >= DAY && settings(&app).check_updates {
                waited = 0;
                if let Some(version) = fetch(&link).and_then(|answer| newer(&answer, env!("CARGO_PKG_VERSION"))) {
                    let fresh = radio(&app).update.replace(version.clone()).as_ref() != Some(&version);
                    if fresh {
                        let _ = app.emit("update", version);
                    }
                }
            }
            std::thread::sleep(Duration::from_secs(60));
            waited = waited.saturating_add(1);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_newer_version_counts() {
        let answer = |tag: &str| newer(format!(r#"{{"tag_name":"{tag}"}}"#).as_bytes(), "0.9.2");
        assert_eq!(answer("v0.10.0").as_deref(), Some("0.10.0"));
        assert_eq!(answer("1.0.0").as_deref(), Some("1.0.0"));
        for tag in ["v0.9.2", "v0.9.1", "v0.8.10", "v1.0", "v1.0.0-beta", "привет", ""] {
            assert_eq!(answer(tag), None, "{tag}");
        }
        assert_eq!(newer(b"<html>", "0.9.2"), None);
        assert_eq!(newer(b"{}", "0.9.2"), None);
    }
}
