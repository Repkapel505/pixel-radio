//! macOS: спрашиваем Spotify и Music через osascript. Плееры не запускаем, говорим только с открытыми.
use super::{image_url, Command, Session};
use crate::app;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::Duration;
use tauri::AppHandle;

const POLL: &str = include_str!("mac/poll.js");
const COMMAND: &str = include_str!("mac/command.js");

fn osascript(script: &str, args: &[&str]) -> Option<String> {
    let out = std::process::Command::new("osascript").args(["-l", "JavaScript", "-e", script]).args(args).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
}

#[derive(Deserialize)]
struct Found {
    id: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    artist: String,
    playing: bool,
    position: f64,
    duration: f64,
    volume: f64,
    cover: Option<String>,
}

// curl есть в каждой macOS, поэтому своя библиотека для одной картинки не нужна
fn download(url: &str) -> Option<String> {
    let out = std::process::Command::new("curl").args(["-sfL", "--proto", "=https", "--max-time", "10", "--max-filesize", "5000000", "--", url]).output().ok()?;
    out.status.success().then(|| image_url(&out.stdout)).flatten()
}

fn perform(command: Command) {
    let (name, id) = match &command {
        Command::Toggle(id) => ("toggle".to_string(), id),
        Command::Pause(id) => ("pause".to_string(), id),
        Command::Next(id) => ("next".to_string(), id),
        Command::Prev(id) => ("prev".to_string(), id),
        Command::Volume(id, level) => (format!("volume:{level:.2}"), id),
    };
    osascript(COMMAND, &[&name, id]);
}

pub fn run(app: AppHandle, inbox: Receiver<Command>) {
    let mut covers: HashMap<String, String> = HashMap::new();
    loop {
        if let Some(list) = osascript(POLL, &[]).and_then(|out| serde_json::from_str::<Vec<Found>>(&out).ok()) {
            let now = app::now();
            let mut links = Vec::new();
            let sessions = list
                .into_iter()
                .map(|f| {
                    links.push((f.id.clone(), f.cover.unwrap_or_default()));
                    Session { id: f.id, title: f.title, artist: f.artist, playing: f.playing, position: f.position, duration: f.duration, volume: f.volume, updated: now }
                })
                .collect();
            app::on_sessions(&app, sessions);
            for (id, url) in links {
                if covers.get(&id) == Some(&url) {
                    continue;
                }
                covers.insert(id.clone(), url.clone());
                let app = app.clone();
                std::thread::spawn(move || app::on_cover(&app, &id, download(&url)));
            }
        }
        let mut pause = Duration::from_secs(1);
        loop {
            match inbox.recv_timeout(pause) {
                Ok(command) => { perform(command); pause = Duration::from_millis(60); }
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    }
}
