//! Прятки: радио уходит, когда на его экране игра или видео на весь экран, и само возвращается.
//! На маке это не нужно: там полный экран живёт на отдельном рабочем столе.

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Move { Hide, Show }

#[derive(Default)]
pub struct Shy {
    seconds: u32, // сколько секунд подряд экран занят
    hid: bool,    // спрятали мы, а не человек
}

const PATIENCE: u32 = 2; // мелькнувшее меню или Alt+Tab прятать радио не должны

impl Shy {
    /// Зовём раз в секунду. Прячемся только в начале игры: если радио достали поверх неё руками, не спорим
    pub fn tick(&mut self, busy: bool, visible: bool, enabled: bool) -> Option<Move> {
        self.seconds = if busy && enabled { self.seconds + 1 } else { 0 };
        if self.seconds == PATIENCE && visible {
            self.hid = true;
            return Some(Move::Hide);
        }
        if self.hid && self.seconds == 0 {
            self.hid = false;
            return (!visible).then_some(Move::Show);
        }
        None
    }

    /// Человек сам показал или спрятал радио: дальше решает он
    pub fn forget(&mut self) {
        self.hid = false;
    }
}

#[cfg(windows)]
pub mod screen {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetWindowLongW, GetWindowRect, ShowWindowAsync, GWL_EXSTYLE, GWL_STYLE, SW_HIDE, SW_SHOWNOACTIVATE, WS_CAPTION, WS_EX_TOOLWINDOW,
    };

    // Рабочий стол, Alt+Tab и меню «Пуск» тоже размером с экран
    const SYSTEM: [&str; 4] = ["Progman", "WorkerW", "XamlExplorerHostIslandWindow", "Windows.UI.Core.CoreWindow"];

    /// Занят ли экран, на котором стоит радио, окном без рамки во весь экран
    pub fn is_busy(radio: isize) -> bool {
        let radio = HWND(radio as *mut _);
        unsafe {
            let front = GetForegroundWindow();
            if front.is_invalid() || front == radio {
                return false;
            }
            let monitor = MonitorFromWindow(front, MONITOR_DEFAULTTONEAREST);
            if monitor != MonitorFromWindow(radio, MONITOR_DEFAULTTONEAREST) {
                return false;
            }
            // У развёрнутого окна заголовок остаётся, у полноэкранного его нет
            let framed = GetWindowLongW(front, GWL_STYLE) as u32 & WS_CAPTION.0 == WS_CAPTION.0;
            if framed || GetWindowLongW(front, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0 {
                return false;
            }
            let mut name = [0; 64];
            let length = GetClassNameW(front, &mut name) as usize;
            if SYSTEM.contains(&String::from_utf16_lossy(&name[..length]).as_str()) {
                return false;
            }
            let (mut own, mut info) = (RECT::default(), MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() });
            if GetWindowRect(front, &mut own).is_err() || !GetMonitorInfoW(monitor, &mut info).as_bool() {
                return false;
            }
            let all = info.rcMonitor;
            own.left <= all.left && own.top <= all.top && own.right >= all.right && own.bottom >= all.bottom
        }
    }

    /// Показать или спрятать напрямую, не отбирая фокус у программы, в которой сейчас работают.
    /// Tauri об этом не узнает и свою следующую команду может счесть лишней, поэтому windows_ui зовёт и его, и нас
    pub fn show(radio: isize, on: bool) {
        let _ = unsafe { ShowWindowAsync(HWND(radio as *mut _), if on { SW_SHOWNOACTIVATE } else { SW_HIDE }) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn play(shy: &mut Shy, visible: &mut bool, busy: &[bool]) -> Vec<Option<Move>> {
        busy.iter().map(|busy| {
            let step = shy.tick(*busy, *visible, true);
            if let Some(step) = step { *visible = step == Move::Show; }
            step
        }).collect()
    }

    #[test]
    fn hides_for_the_game_and_comes_back() {
        let (mut shy, mut visible) = (Shy::default(), true);
        assert_eq!(play(&mut shy, &mut visible, &[true, false, true, true, true, false, false]), [None, None, None, Some(Move::Hide), None, Some(Move::Show), None]);
    }

    #[test]
    fn respects_the_human() {
        // Спрятали руками до игры: после игры не выскакиваем
        let (mut shy, mut visible) = (Shy::default(), false);
        assert_eq!(play(&mut shy, &mut visible, &[true, true, true, false]), [None; 4]);
        // Достали поверх игры: больше не прячем, пока она идёт
        let (mut shy, mut visible) = (Shy::default(), true);
        play(&mut shy, &mut visible, &[true, true]);
        shy.forget();
        visible = true;
        assert_eq!(play(&mut shy, &mut visible, &[true, true, false]), [None; 3]);
    }

    #[test]
    fn switched_off_in_the_middle() {
        let (mut shy, mut visible) = (Shy::default(), true);
        play(&mut shy, &mut visible, &[true, true]);
        assert_eq!(shy.tick(true, false, false), Some(Move::Show));
    }
}
