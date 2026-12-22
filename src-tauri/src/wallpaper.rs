//! Узнаёт, какие обои сейчас на экране: Wallpaper Engine или обычные. Только читает, ничего не меняет.
use crate::{app, media::image_url, settings::Settings, steam};
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const POLL: Duration = Duration::from_millis(if cfg!(target_os = "macos") { 10_000 } else { 1500 });
type Any = Box<dyn std::error::Error>;

#[derive(Clone, Serialize)]
pub struct Wallpaper {
    pub key: String,
    pub title: Option<String>,
    pub system: bool,
    pub image: String,
}

#[derive(Default)]
struct Watch {
    engine_runs: Option<bool>, // None: ещё не знаем, верим, что запущен
    folder: Option<PathBuf>,
    last: Option<String>,
    started: bool,
}

#[derive(Default)]
pub struct Watcher(Mutex<Watch>);

fn stamp(file: &Path) -> Result<String, Any> {
    let info = fs::metadata(file)?;
    Ok(format!("{}|{}|{}", file.display(), info.modified()?.duration_since(UNIX_EPOCH)?.as_millis(), info.len()))
}

fn read_json(file: &Path) -> Result<Value, Any> {
    Ok(serde_json::from_str(fs::read_to_string(file)?.trim_start_matches('\u{feff}'))?)
}

// ---------- Wallpaper Engine ----------
fn read_engine(root: &Path) -> Result<Option<Wallpaper>, Any> {
    let config = read_json(&root.join("config.json"))?;
    // Настройки лежат под именем пользователя Windows
    let own = std::env::var("USERNAME").ok().and_then(|name| config.get(&name));
    let profiles = own.into_iter().chain(config.as_object().into_iter().flat_map(|c| c.values()));
    let selected = profiles.filter_map(|p| p.pointer("/general/wallpaperconfig/selectedwallpapers")?.as_object()).next();
    let file = selected.into_iter().flat_map(|s| s.values()).find_map(|w| w.get("file")?.as_str());
    // project.json лежит рядом с обоями или на пару папок выше
    let Some(dir) = file.and_then(|f| Path::new(f).ancestors().skip(1).take(3).find(|d| d.join("project.json").exists())) else { return Ok(None) };

    let project = read_json(&dir.join("project.json"))?;
    let preview = dir.join(project.get("preview").and_then(Value::as_str).unwrap_or("preview.jpg"));
    let Some(image) = fs::read(preview).ok().and_then(|bytes| image_url(&bytes)) else { return Ok(None) };
    let title = project.get("title").and_then(Value::as_str).map(String::from);
    Ok(Some(Wallpaper { key: title.clone().unwrap_or("без названия".into()), title, system: false, image }))
}

// ---------- Обычные обои ----------
// Windows сама держит копию текущих обоев в этом файле, без расширения
#[cfg(windows)]
fn system_file() -> Result<PathBuf, Any> {
    Ok(PathBuf::from(std::env::var("APPDATA")?).join("Microsoft\\Windows\\Themes\\TranscodedWallpaper"))
}

#[cfg(windows)]
fn system_bytes(file: &Path) -> Result<Vec<u8>, Any> {
    Ok(fs::read(file)?)
}

#[cfg(not(windows))]
fn output(program: &str, args: &[&str]) -> Result<String, Any> {
    let out = std::process::Command::new(program).args(args).output()?;
    if out.status.success() { Ok(String::from_utf8(out.stdout)?.trim().to_string()) } else { Err(String::from_utf8_lossy(&out.stderr).into()) }
}

// Без разрешений: спрашиваем рабочий стол напрямую, а не через «Системные события»
#[cfg(not(windows))]
fn system_file() -> Result<PathBuf, Any> {
    const SCRIPT: &str = "ObjC.import('AppKit'); ObjC.unwrap($.NSWorkspace.sharedWorkspace.desktopImageURLForScreen($.NSScreen.mainScreen).path)";
    Ok(output("osascript", &["-l", "JavaScript", "-e", SCRIPT])?.into())
}

// На маке обои часто в HEIC, его мало кто открывает. sips есть в каждой macOS
#[cfg(not(windows))]
fn system_bytes(file: &Path) -> Result<Vec<u8>, Any> {
    let copy = std::env::temp_dir().join(format!("pixel-radio-{}.jpg", std::process::id()));
    output("sips", &["-s", "format", "jpeg", "-Z", "512", &file.to_string_lossy(), "--out", &copy.to_string_lossy()])?;
    let bytes = fs::read(&copy)?;
    let _ = fs::remove_file(&copy);
    Ok(bytes)
}

fn read_system(file: &Path) -> Result<Option<Wallpaper>, Any> {
    let small = image::load_from_memory(&system_bytes(file)?)?.thumbnail(512, 512).to_rgb8();
    let mut jpeg = Cursor::new(Vec::new());
    small.write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 85))?;
    Ok(image_url(&jpeg.into_inner()).map(|image| Wallpaper { key: stamp(file).unwrap_or_default(), title: None, system: true, image }))
}

impl Watch {
    fn look(&mut self, settings: &Settings) -> Result<Option<Option<Wallpaper>>, Any> {
        let root = settings.wallpaper_engine_path.as_ref().map(PathBuf::from).or(self.folder.clone());
        let engine = root.filter(|r| settings.wallpaper_source == "auto" && self.engine_runs != Some(false) && r.join("config.json").exists());
        let (mark, file) = match &engine {
            Some(root) => (stamp(&root.join("config.json"))?, None),
            None => {
                let file = system_file()?;
                if file.exists() { (stamp(&file)?, Some(file)) } else { ("none".into(), None) }
            }
        };
        if self.last.as_ref() == Some(&mark) {
            return Ok(None);
        }
        let wallpaper = match (&engine, &file) {
            (Some(root), _) => read_engine(root)?,
            (None, Some(file)) => read_system(file)?,
            _ => None,
        };
        self.last = Some(mark);
        Ok(Some(wallpaper))
    }
}

/// Проверяет обои прямо сейчас. Если уже кто-то проверяет, не мешает ему
pub fn update(app: &AppHandle) {
    let watcher = app.state::<Watcher>();
    let settings = app::settings(app);
    let found = match watcher.0.try_lock() {
        Ok(mut watch) if watch.started => watch.look(&settings),
        _ => return, // папка ещё не найдена, иначе мелькнули бы обычные обои
    };
    match found {
        Ok(Some(wallpaper)) => app::on_wallpaper(app, wallpaper),
        Ok(None) => {}
        // Файл могли читать в момент записи: оставляем прошлые цвета и пробуем снова
        Err(error) => eprintln!("Обои не прочитались: {error}"),
    }
}

#[cfg(windows)]
pub fn engine_runs(app: &AppHandle, runs: bool) {
    app.state::<Watcher>().0.lock().unwrap().engine_runs = Some(runs);
    let app = app.clone();
    std::thread::spawn(move || update(&app));
}

pub fn folder(app: &AppHandle) -> Option<String> {
    let found = app.state::<Watcher>().0.lock().unwrap().folder.clone();
    app::settings(app).wallpaper_engine_path.or(found.map(|f| f.display().to_string()))
}

pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        let folder = steam::find_wallpaper_engine();
        {
            let watcher = app.state::<Watcher>();
            let mut watch = watcher.0.lock().unwrap();
            watch.folder = folder;
            watch.started = true;
        }
        loop {
            update(&app);
            std::thread::sleep(POLL);
        }
    });
}
