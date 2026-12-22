//! Окно радио и окно настроек: размер, место на экране, клики сквозь пустоту.
use crate::app::{radio, settings, text};
use crate::store::{own_folder, Store};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, LogicalSize, Manager, Monitor, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

// Те же размеры записаны в VIEWS (ui/scene.js), пустота сверху в style.css (.panel)
struct Size { width: f64, height: f64, empty_top: f64 }
const FULL: Size = Size { width: 360.0, height: 544.0, empty_top: 100.0 };
const MINI: Size = Size { width: 208.0, height: 268.0, empty_top: 52.0 };
const MARGIN: f64 = 16.0;

fn size(mini: bool) -> Size {
    if mini { MINI } else { FULL }
}

/// Где радио стояло. Координаты без учёта масштаба экрана, как их писала прежняя версия
#[derive(Clone, Default, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct Place {
    x: Option<f64>,
    y: Option<f64>,
    pub mini: bool,
}

/// Держит ли мышь радио и пропускает ли окно клики
#[derive(Default)]
pub struct Mouse { pub holding: AtomicBool, through: AtomicBool, moved: AtomicBool }

// ---------- Место ----------
/// Вернуть радио туда, где его оставили, если этот монитор ещё подключён. Иначе в правый нижний угол
fn start_position(app: &AppHandle, place: &Place) -> Option<PhysicalPosition<i32>> {
    let own = size(place.mini);
    let monitors = app.available_monitors().unwrap_or_default();
    if let (Some(x), Some(y)) = (place.x, place.y) {
        let holds = |m: &&Monitor| {
            let scale = m.scale_factor();
            let (left, top) = (m.position().x as f64 / scale, m.position().y as f64 / scale);
            let (right, bottom) = (left + m.size().width as f64 / scale, top + m.size().height as f64 / scale);
            let (cx, cy) = (x + own.width / 2.0, y + own.height / 2.0);
            cx > left && cx < right && cy > top && cy < bottom
        };
        if let Some(m) = monitors.iter().find(holds) {
            return Some(PhysicalPosition::new((x * m.scale_factor()).round() as i32, (y * m.scale_factor()).round() as i32));
        }
    }
    let m = app.primary_monitor().ok().flatten().or(monitors.into_iter().next())?;
    let (area, scale) = (m.work_area(), m.scale_factor());
    Some(PhysicalPosition::new(
        area.position.x + area.size.width as i32 - ((own.width + MARGIN) * scale) as i32,
        area.position.y + area.size.height as i32 - ((own.height + MARGIN) * scale) as i32,
    ))
}

/// Окно тащат, и событий много, поэтому на диск пишем не чаще раза в секунду
pub fn save_place(app: &AppHandle, always: bool) {
    if !app.state::<Mouse>().moved.swap(false, Ordering::Relaxed) && !always {
        return;
    }
    let Some(window) = app.get_webview_window("main") else { return };
    let (Ok(at), Ok(scale)) = (window.outer_position(), window.scale_factor()) else { return };
    let round = |v: i32| Some((v as f64 / scale).round());
    let place = Place { x: round(at.x), y: round(at.y), mini: radio(app).mini };
    app.state::<Store>().save("window.json", &place);
}

/// Меняем размер от того угла, который ближе к краю экрана: радио не уползает из своего места
pub fn set_mini(app: &AppHandle, on: bool) -> tauri::Result<()> {
    if std::mem::replace(&mut radio(app).mini, on) == on {
        return Ok(());
    }
    let Some(window) = app.get_webview_window("main") else { return Ok(()) };
    let (at, old) = (window.outer_position()?, window.outer_size()?);
    let new = size(on);
    window.set_size(LogicalSize::new(new.width, new.height))?;
    if let Some(m) = window.current_monitor()? {
        let area = m.work_area();
        let scale = window.scale_factor()?;
        let place = |at: i32, old: u32, new: f64, start: i32, length: u32| {
            let (old, new, length) = (old as i32, (new * scale).round() as i32, length as i32);
            let far = at + old / 2 > start + length / 2;
            (if far { at + old - new } else { at }).min(start + length - new).max(start)
        };
        window.set_position(PhysicalPosition::new(
            place(at.x, old.width, new.width, area.position.x, area.size.width),
            place(at.y, old.height, new.height, area.position.y, area.size.height),
        ))?;
    }
    app.state::<Mouse>().moved.store(true, Ordering::Relaxed);
    Ok(())
}

// ---------- Мышь ----------
/// Над радио окно прозрачное, там вылетают ноты. Клики по пустоте проваливаются в окно под радио
pub fn let_clicks_through(app: &AppHandle, window: &WebviewWindow) {
    let mouse = app.state::<Mouse>();
    if mouse.holding.load(Ordering::Relaxed) {
        return; // радио крутят, и рука может уйти выше края
    }
    let (Ok(cursor), Ok(at), Ok(scale)) = (app.cursor_position(), window.outer_position(), window.scale_factor()) else { return };
    let empty = cursor.y - (at.y as f64) < size(radio(app).mini).empty_top * scale;
    if mouse.through.swap(empty, Ordering::Relaxed) != empty {
        let _ = window.set_ignore_cursor_events(empty);
    }
}

// ---------- Окна ----------
pub fn show_radio(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn toggle_radio(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    if window.is_visible().unwrap_or(false) {
        let _ = window.hide();
    } else {
        show_radio(app);
    }
}

fn builder<'a>(app: &'a AppHandle, label: &str, page: &str) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App(page.into())).always_on_top(settings(app).always_on_top);
    match own_folder() {
        Some(dir) => builder.data_directory(dir.join("webview")),
        None => builder,
    }
}

pub fn open_radio(app: &AppHandle, place: &Place) -> tauri::Result<()> {
    let own = size(place.mini);
    let window = builder(app, "main", "index.html")
        .title("Pixel Radio")
        .inner_size(own.width, own.height)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .skip_taskbar(true)
        .visible(false)
        .build()?;
    if let Some(at) = start_position(app, place) {
        window.set_position(at)?;
        // Экран с другим масштабом: размер считался для главного монитора
        window.set_size(LogicalSize::new(own.width, own.height))?;
    }
    let copy = app.clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::Moved(_) = event {
            copy.state::<Mouse>().moved.store(true, Ordering::Relaxed);
        }
    });
    window.show()
}

pub fn open_settings(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("settings") {
        window.unminimize()?;
        window.show()?;
        return window.set_focus();
    }
    let window = builder(app, "settings", "settings.html").title(text(app, "settingsTitle")).inner_size(440.0, 720.0).min_inner_size(380.0, 320.0).build()?;
    let copy = app.clone();
    window.on_window_event(move |event| {
        // Окно могли закрыть, пока оно ждало нажатие
        if let tauri::WindowEvent::Destroyed = event {
            // В отдельном потоке, чтобы не задерживать закрытие окна
            let app = copy.clone();
            std::thread::spawn(move || crate::hotkeys::register(&app));
        }
    });
    Ok(())
}
