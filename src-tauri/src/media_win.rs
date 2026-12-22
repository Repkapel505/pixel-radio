//! Windows: медиасессии (то, что видно в панельке громкости) и ползунки приложений из микшера.
use super::{image_url, is_dj, Command, Repeat, Session};
use crate::app;
use std::collections::HashMap;
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};
use tauri::AppHandle;
use windows::core::{Interface, Result, RuntimeType, HSTRING};
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Player, GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionMediaProperties as Track, GlobalSystemMediaTransportControlsSessionPlaybackInfo as PlaybackInfo,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Media::MediaPlaybackAutoRepeatMode as RepeatMode;
use windows::Storage::Streams::DataReader;
use windows::Win32::Foundation::{CloseHandle, E_FAIL};
use windows::Win32::Media::Audio::{
    eMultimedia, eRender, AudioSessionStateExpired, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator,
};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows_future::{AsyncStatus, IAsyncOperation};

const POLL: Duration = Duration::from_millis(800);
const PROCESSES_LIVE: Duration = Duration::from_secs(4);
const COVER_CHECKS: u32 = 6; // новая картинка часто приходит позже нового названия, поэтому проверяем несколько раз

/// Ответа Windows ждём не дольше трёх секунд: зависший плеер не должен повесить радио
fn wait<T: RuntimeType + 'static>(operation: IAsyncOperation<T>) -> Result<T> {
    let begin = Instant::now();
    while operation.Status()? == AsyncStatus::Started {
        if begin.elapsed() > Duration::from_secs(3) {
            return Err(E_FAIL.into());
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    operation.GetResults()
}

// ---------- Процессы и микшер ----------
type Processes = HashMap<u32, String>;

fn processes() -> Processes {
    let mut found = HashMap::new();
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return found };
        let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        while more {
            let end = entry.szExeFile.iter().position(|c| *c == 0).unwrap_or(entry.szExeFile.len());
            let name = String::from_utf16_lossy(&entry.szExeFile[..end]).to_lowercase();
            found.insert(entry.th32ProcessID, name.trim_end_matches(".exe").to_string());
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }
    found
}

/// Имя процесса обычно спрятано в id медиасессии. Firefox вместо имени отдаёт хеш из 16 знаков
fn matches(id: &str, process: &str) -> bool {
    if process.len() < 3 {
        return false;
    }
    let hash = id.len() == 16 && id.chars().all(|c| c.is_ascii_digit() || ('A'..='F').contains(&c));
    id.to_lowercase().contains(process) || (process == "firefox" && hash)
}

fn mixer(id: &str, processes: &Processes) -> Result<Vec<ISimpleAudioVolume>> {
    let mut found = Vec::new();
    unsafe {
        let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let manager: IAudioSessionManager2 = devices.GetDefaultAudioEndpoint(eRender, eMultimedia)?.Activate(CLSCTX_ALL, None)?;
        let sessions = manager.GetSessionEnumerator()?;
        for i in 0..sessions.GetCount()? {
            let Ok(control) = sessions.GetSession(i).and_then(|s| s.cast::<IAudioSessionControl2>()) else { continue };
            if control.GetState()? == AudioSessionStateExpired {
                continue;
            }
            let Ok(pid) = control.GetProcessId() else { continue };
            if processes.get(&pid).is_some_and(|name| matches(id, name)) {
                found.push(control.cast()?);
            }
        }
    }
    Ok(found)
}

fn volume(id: &str, processes: &Processes) -> f64 {
    let levels = mixer(id, processes).unwrap_or_default().into_iter().filter_map(|v| unsafe { v.GetMasterVolume() }.ok());
    let max = levels.fold(-1.0, |max: f64, level| max.max(level.into()));
    (max * 100.0).round() / 100.0
}

// ---------- Медиасессии ----------
/// Режимы сообщаем, только если плеер даёт их и переключать
fn modes(info: &PlaybackInfo) -> Result<(Option<bool>, Option<Repeat>)> {
    let controls = info.Controls()?;
    let shuffle = info.IsShuffleActive().and_then(|v| v.Value()).ok().filter(|_| controls.IsShuffleEnabled().unwrap_or(false));
    let repeat = info.AutoRepeatMode().and_then(|v| v.Value()).ok().filter(|_| controls.IsRepeatEnabled().unwrap_or(false));
    let repeat = repeat.map(|mode| match mode {
        RepeatMode::Track => Repeat::Track,
        RepeatMode::List => Repeat::List,
        _ => Repeat::Off,
    });
    Ok((shuffle, repeat))
}

fn describe(player: &Player, track: &Track, processes: &Processes) -> Result<Session> {
    let time = player.GetTimelineProperties()?;
    let info = player.GetPlaybackInfo()?;
    let (shuffle, repeat) = modes(&info).unwrap_or_default();
    let id = player.SourceAppUserModelId()?.to_string();
    let seconds = |ticks: i64| (ticks as f64 / 10_000.0).round() / 1000.0;
    Ok(Session {
        title: track.Title()?.to_string(),
        artist: track.Artist()?.to_string(),
        playing: info.PlaybackStatus()? == Status::Playing,
        position: seconds(time.Position()?.Duration),
        duration: seconds(time.EndTime()?.Duration),
        volume: volume(&id, processes),
        updated: time.LastUpdatedTime()?.UniversalTime / 10_000 - 11_644_473_600_000, // Windows считает время с 1601 года
        shuffle,
        repeat,
        dj: is_dj(&id, &track.AlbumTitle()?.to_string(), track.TrackNumber()?),
        id,
    })
}

fn read_cover(track: &Track) -> Result<Vec<u8>> {
    let Ok(thumbnail) = track.Thumbnail() else { return Ok(Vec::new()) };
    let stream = wait(thumbnail.OpenReadAsync()?)?;
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
    let load: IAsyncOperation<u32> = reader.LoadAsync(stream.Size()? as u32)?.cast()?;
    let mut bytes = vec![0; wait(load)? as usize];
    reader.ReadBytes(&mut bytes)?;
    Ok(bytes)
}

#[derive(Default)]
struct Cover {
    track: String,
    checks: u32,
    sent: Option<Vec<u8>>,
}

fn update_cover(app: &AppHandle, covers: &mut HashMap<String, Cover>, id: &str, track: &Track) -> Result<()> {
    let cover = covers.entry(id.to_string()).or_default();
    let name = format!("{}|{}", track.Title()?, track.Artist()?);
    if cover.track != name {
        cover.track = name;
        cover.checks = 0;
    }
    if cover.checks >= COVER_CHECKS {
        return Ok(());
    }
    cover.checks += 1;
    let bytes = read_cover(track)?;
    if cover.sent.as_ref() != Some(&bytes) {
        app::on_cover(app, id, image_url(&bytes));
        cover.sent = Some(bytes);
    }
    Ok(())
}

fn perform(manager: &Manager, command: Command) -> Result<()> {
    let find = |id: &str| -> Result<Player> {
        let wanted = HSTRING::from(id);
        manager.GetSessions()?.into_iter().find(|s| s.SourceAppUserModelId().is_ok_and(|own| own == wanted)).ok_or(E_FAIL.into())
    };
    match command {
        Command::Toggle(id) => wait(find(&id)?.TryTogglePlayPauseAsync()?)?,
        Command::Pause(id) => wait(find(&id)?.TryPauseAsync()?)?,
        Command::Next(id) => wait(find(&id)?.TrySkipNextAsync()?)?,
        Command::Prev(id) => wait(find(&id)?.TrySkipPreviousAsync()?)?,
        Command::Shuffle(id, on) => wait(find(&id)?.TryChangeShuffleActiveAsync(on)?)?,
        Command::Repeat(id, mode) => {
            let mode = match mode {
                Repeat::Off => RepeatMode::None,
                Repeat::List => RepeatMode::List,
                Repeat::Track => RepeatMode::Track,
            };
            wait(find(&id)?.TryChangeAutoRepeatModeAsync(mode)?)?
        }
        Command::Volume(id, level) => {
            for slider in mixer(&id, &processes())? {
                unsafe { slider.SetMasterVolume(level.clamp(0.0, 1.0) as f32, std::ptr::null())? };
            }
            true
        }
    };
    Ok(())
}

pub fn run(app: AppHandle, inbox: Receiver<Command>) {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
    let mut covers = HashMap::new();
    let mut last: Option<Vec<Session>> = None;
    let mut engine = None;
    let mut manager = None;
    let mut known = (processes(), Instant::now());
    loop {
        if manager.is_none() {
            manager = Manager::RequestAsync().and_then(wait).ok();
        }
        // Список всех программ дорогой, берём его реже. Но если плеер не нашёлся в микшере, то сразу
        let lost = last.iter().flatten().any(|s| s.volume < 0.0);
        if lost || known.1.elapsed() > PROCESSES_LIVE {
            known = (processes(), Instant::now());
        }
        let processes = &known.0;
        let runs = processes.values().any(|name| name == "wallpaper64" || name == "wallpaper32");
        if engine != Some(runs) {
            engine = Some(runs);
            app::on_engine(&app, runs);
        }
        let mut list = Vec::new();
        for player in manager.iter().filter_map(|m: &Manager| m.GetSessions().ok()).flatten() {
            // Плеер мог закрыться прямо во время опроса: тогда просто пропускаем его
            let Ok(track) = player.TryGetMediaPropertiesAsync().and_then(wait) else { continue };
            let Ok(session) = describe(&player, &track, processes) else { continue };
            let _ = update_cover(&app, &mut covers, &session.id, &track);
            list.push(session);
        }
        if last.as_ref() != Some(&list) {
            app::on_sessions(&app, list.clone());
            last = Some(list);
        }

        // Ждём команду, а не спим: на кнопки радио отвечает сразу
        let mut pause = POLL;
        loop {
            match inbox.recv_timeout(pause) {
                Ok(command) => {
                    if let Some(manager) = &manager {
                        let _ = perform(manager, command);
                    }
                    pause = Duration::from_millis(60);
                }
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_app_in_the_mixer() {
        assert!(matches("Spotify.exe", "spotify"));
        assert!(matches("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "spotify"));
        assert!(matches("308046B0AF4A39CB", "firefox"));
        assert!(!matches("308046B0AF4A39CB", "chrome"));
        assert!(!matches("Chrome", "me"));
    }
}
