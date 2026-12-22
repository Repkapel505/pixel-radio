//! Один источник за раз: кто заиграл последним, тот и звучит, остальных ставим на паузу.
use crate::media::Session;
use std::collections::HashSet;

#[derive(Default)]
pub struct OnlyOne {
    before: HashSet<String>, // кто звучал в прошлый раз
}

impl OnlyOne {
    /// Возвращает, кого поставить на паузу. Срабатывает только в момент старта:
    /// плеер останавливается не сразу, и повторы ему ни к чему
    pub fn check(&mut self, sessions: &[Session], enabled: bool) -> Vec<String> {
        let now: Vec<String> = sessions.iter().filter(|s| enabled && s.playing).map(|s| s.id.clone()).collect();
        // Если звучали уже при запуске радио, оставляем первого: его же радио и показывает
        let started = now.iter().find(|id| !self.before.contains(*id)).cloned();
        self.before = now.iter().cloned().collect();
        match started {
            Some(started) => now.into_iter().filter(|id| *id != started).collect(),
            None => Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn step(rule: &mut OnlyOne, spotify: bool, browser: bool, enabled: bool) -> Vec<String> {
        let one = |id: &str, playing| Session { id: id.into(), playing, ..Default::default() };
        rule.check(&[one("spotify", spotify), one("browser", browser)], enabled)
    }

    #[test]
    fn new_source_stops_the_old_one() {
        let mut r = OnlyOne::default();
        assert!(step(&mut r, true, false, true).is_empty());
        assert_eq!(step(&mut r, true, true, true), ["spotify"]);
        assert!(step(&mut r, true, true, true).is_empty(), "не долбим повторно");
        step(&mut r, false, true, true);
        assert_eq!(step(&mut r, true, true, true), ["browser"]);
    }

    #[test]
    fn gap_between_tracks_is_fine() {
        let mut r = OnlyOne::default();
        for playing in [true, false, true] {
            assert!(step(&mut r, playing, false, true).is_empty());
        }
    }

    #[test]
    fn off_then_on() {
        let mut r = OnlyOne::default();
        assert!(step(&mut r, true, true, false).is_empty());
        assert_eq!(step(&mut r, true, true, true), ["browser"]);
    }
}
