//! Таймер сна: в последнюю минуту плавно убирает звук, ставит паузу и возвращает прежнюю громкость.
use crate::media::{Command, Session};

const FADE_MS: i64 = 60_000;
const RESTORE_MS: i64 = 2000; // пауза срабатывает не мгновенно, поэтому громкость возвращаем чуть позже

#[derive(Clone)]
struct Saved {
    id: String,
    level: f64,
}

#[derive(Default)]
pub struct Sleep {
    until: Option<i64>,
    fading: Option<Saved>,           // пока звук затихает
    restoring: Option<(Saved, i64)>, // после паузы: что вернуть и когда
}

fn volume(saved: Saved) -> Command {
    Command::Volume(saved.id, saved.level)
}

/// Каждый метод возвращает команды плееру
impl Sleep {
    pub fn set(&mut self, minutes: f64, now: i64) -> Option<Command> {
        self.until = (minutes > 0.0).then(|| now + (minutes * 60_000.0) as i64);
        self.fading.take().map(volume)
    }

    /// Громкость тронули руками: значит, ещё не спят
    pub fn touched(&mut self) {
        if self.fading.take().is_some() {
            self.until = None;
        }
    }

    /// Программу закрывают посреди затухания: не оставлять плеер тихим
    pub fn stop(&mut self) -> Option<Command> {
        self.until = None;
        let restoring = self.restoring.take().map(|(saved, _)| saved);
        self.fading.take().or(restoring).map(volume)
    }

    pub fn minutes_left(&self, now: i64) -> i64 {
        self.until.map_or(0, |until| ((until - now) as f64 / 60_000.0).ceil().max(1.0) as i64)
    }

    pub fn tick(&mut self, playing: Option<&Session>, now: i64) -> Vec<Command> {
        let mut commands = Vec::new();
        if self.restoring.as_ref().is_some_and(|(_, at)| now >= *at) {
            commands.extend(self.restoring.take().map(|(saved, _)| volume(saved)));
        }
        let Some(until) = self.until else { return commands };
        let left = until - now;
        if left <= 0 {
            let fading = self.fading.take();
            let id = fading.as_ref().map(|f| f.id.clone()).or(playing.map(|s| s.id.clone()));
            commands.extend(id.map(Command::Pause));
            self.restoring = fading.map(|saved| (saved, now + RESTORE_MS));
            self.until = None;
        } else if left <= FADE_MS {
            if self.fading.is_none() {
                self.fading = playing.filter(|s| s.volume > 0.0).map(|s| Saved { id: s.id.clone(), level: s.volume });
            }
            if let Some(f) = &self.fading {
                commands.push(Command::Volume(f.id.clone(), f.level * left as f64 / FADE_MS as f64));
            }
        }
        commands
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct World { time: i64, volume: f64, playing: bool, changes: u32, sleep: Sleep }
    impl World {
        fn new(minutes: f64) -> Self {
            let mut sleep = Sleep::default();
            sleep.set(minutes, 0);
            World { time: 0, volume: 0.8, playing: true, changes: 0, sleep }
        }
        fn apply(&mut self, commands: impl IntoIterator<Item = Command>) {
            for command in commands {
                match command {
                    Command::Volume(_, level) => { self.volume = level; self.changes += 1; }
                    Command::Pause(_) => self.playing = false,
                    _ => {}
                }
            }
        }
        fn run(&mut self, seconds: u32) {
            for _ in 0..seconds {
                self.time += 1000;
                let session = Session { id: "x".into(), playing: true, volume: 0.8, ..Default::default() };
                let commands = self.sleep.tick(self.playing.then_some(&session), self.time);
                self.apply(commands);
            }
        }
    }

    #[test]
    fn fades_pauses_and_restores() {
        let mut w = World::new(15.0);
        w.run(14 * 60 - 1);
        assert_eq!(w.changes, 0);
        w.run(31);
        assert!(w.volume < 0.45 && w.volume > 0.35 && w.playing);
        w.run(30);
        assert!(!w.playing && w.volume < 0.05, "громкость не возвращается раньше паузы");
        w.run(3);
        assert_eq!((w.volume, w.sleep.minutes_left(w.time)), (0.8, 0));
    }

    #[test]
    fn switched_off_or_closed_while_fading() {
        let mut w = World::new(1.0);
        w.run(30);
        let command = w.sleep.set(0.0, w.time);
        w.apply(command);
        assert_eq!(w.volume, 0.8);
        w.run(60);
        assert!(w.playing);

        let mut w = World::new(1.0);
        w.run(40);
        let command = w.sleep.stop();
        w.apply(command);
        assert_eq!(w.volume, 0.8);
    }

    #[test]
    fn touching_volume_cancels() {
        let mut w = World::new(1.0);
        w.run(30);
        w.sleep.touched();
        w.volume = 0.6;
        w.run(60);
        assert!(w.volume == 0.6 && w.playing);
    }
}
