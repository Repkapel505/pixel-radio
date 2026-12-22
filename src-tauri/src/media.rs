//! Музыка: что играет и управление. На Windows через медиасессии системы, на маке через AppleScript.
use serde::Serialize;
use std::sync::mpsc::{channel, Sender};
use std::thread::JoinHandle;
use tauri::AppHandle;

#[cfg_attr(windows, path = "media_win.rs")]
#[cfg_attr(target_os = "macos", path = "media_mac.rs")]
mod system;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Session {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub playing: bool,
    pub position: f64,
    pub duration: f64,
    pub volume: f64, // -1, если приложения нет в микшере
    pub updated: i64,
    pub shuffle: Option<bool>,          // None: плеер о режиме не рассказывает, как браузер
    pub repeat: Option<Repeat>,
    pub dj: bool,                       // сейчас говорит диджей Spotify
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Repeat {
    Off,
    List,
    Track,
}

/// Отдельной пометки у диджея нет. Но пока он говорит, «альбом» называется DJ, а номера у «трека» нет.
/// На имя (DJ X) не смотрим: голоса у диджея разные
pub fn is_dj(id: &str, album: &str, number: i32) -> bool {
    id.to_lowercase().contains("spotify") && album == "DJ" && number == 0
}

#[derive(Clone, Debug, PartialEq)]
pub enum Command {
    Toggle(String),
    Pause(String),
    Next(String),
    Prev(String),
    Volume(String, f64),
    Shuffle(String, bool),
    Repeat(String, Repeat),
}

/// Отдельный поток: опрашивает плееры и выполняет команды
pub struct Media {
    commands: Option<Sender<Command>>,
    thread: Option<JoinHandle<()>>,
}

impl Media {
    pub fn start(app: AppHandle) -> Self {
        let (commands, inbox) = channel();
        let thread = std::thread::spawn(move || system::run(app, inbox));
        Media { commands: Some(commands), thread: Some(thread) }
    }

    pub fn send(&self, command: Command) {
        if let Some(commands) = &self.commands {
            let _ = commands.send(command);
        }
    }

    /// Поток доделает последние команды и выйдет сам. Ждём его, но не дольше двух секунд
    pub fn stop(&mut self) {
        self.commands = None;
        if let Some(thread) = self.thread.take() {
            for _ in 0..40 {
                if thread.is_finished() {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
        }
    }
}

/// Тип картинки узнаём по первым байтам: система его не всегда сообщает
pub fn image_url(bytes: &[u8]) -> Option<String> {
    use base64::Engine;
    let kind = match bytes {
        [0x89, b'P', b'N', b'G', ..] => "png",
        [0xFF, 0xD8, 0xFF, ..] => "jpeg",
        [b'R', b'I', b'F', b'F', ..] => "webp",
        [b'G', b'I', b'F', b'8', ..] => "gif",
        [b'B', b'M', ..] => "bmp",
        _ => return None,
    };
    Some(format!("data:image/{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[cfg(test)]
mod tests {
    use super::is_dj;

    #[test]
    fn dj_is_told_from_songs() {
        let id = "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify";
        assert!(is_dj(id, "DJ", 0));
        assert!(!is_dj(id, "DJ", 3), "альбом с таким названием");
        assert!(!is_dj(id, "HELLO", 0));
        assert!(!is_dj("Chrome", "DJ", 0));
    }
}
