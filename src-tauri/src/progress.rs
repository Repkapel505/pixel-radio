//! Инвентарь: считает, сколько ты слушаешь, и выдаёт предметы из data/items.json.
use chrono::{DateTime, Datelike, Days, Local, Timelike};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::LazyLock;

const COUNT_AFTER: f64 = 30.0; // трек засчитан, если звучал хотя бы 30 секунд
const MAX_STEP: f64 = 10.0; // после сна компьютера не приписываем часы

#[derive(Clone, Deserialize, Serialize)]
pub struct Item {
    pub id: String,
    stat: String,
    need: f64,
    #[serde(default)]
    secret: bool,
    icon: Vec<String>,
}
pub static ITEMS: LazyLock<Vec<Item>> = LazyLock::new(|| serde_json::from_str(include_str!("../../data/items.json")).expect("data/items.json"));

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Data {
    pub tracks: u32,
    pub seconds: f64,
    pub night_seconds: f64,
    pub wallpapers: Vec<String>,
    pub streak: u32,
    pub best_streak: u32,
    pub signals: u32,
    pub last_day: Option<String>,
    pub unlocked: Vec<String>,
    pub worn: Vec<String>,
}

/// night: с какого часа, до какого; умеет и через полночь, например [22, 6]
pub fn is_night(night: Option<[u32; 2]>, hour: u32) -> bool {
    match night {
        None => false,
        Some([from, to]) if from <= to => hour >= from && hour < to,
        Some([from, to]) => hour >= from || hour < to,
    }
}

// Без нулей впереди: так дни записывала прежняя версия, и серия не должна оборваться
fn day_of(date: &DateTime<Local>) -> String {
    format!("{}-{}-{}", date.year(), date.month(), date.day())
}

#[derive(Default)]
pub struct Progress {
    pub data: Data,
    track: String,
    heard: f64,
}

impl Progress {
    pub fn new(data: Data) -> Self {
        Progress { data, ..Default::default() }
    }

    fn value(&self, stat: &str) -> f64 {
        let d = &self.data;
        match stat {
            "tracks" => d.tracks.into(),
            "seconds" => d.seconds,
            "nightSeconds" => d.night_seconds,
            "wallpapers" => d.wallpapers.len() as f64,
            "bestStreak" => d.best_streak.into(),
            "signals" => d.signals.into(),
            _ => 0.0,
        }
    }

    /// Новые предметы сразу надеваются
    fn check(&mut self) -> Vec<String> {
        let fresh: Vec<String> = ITEMS.iter().filter(|i| !self.data.unlocked.contains(&i.id) && self.value(&i.stat) >= i.need).map(|i| i.id.clone()).collect();
        self.data.unlocked.extend(fresh.clone());
        self.data.worn.extend(fresh.clone());
        fresh
    }

    /// Вызывается, пока играет музыка. Возвращает id новых предметов
    pub fn listen(&mut self, track: &str, elapsed: f64, night: Option<[u32; 2]>, now: DateTime<Local>) -> Vec<String> {
        let step = elapsed.clamp(0.0, MAX_STEP);
        self.data.seconds += step;
        if is_night(night, now.hour()) {
            self.data.night_seconds += step;
        }
        if track != self.track {
            self.track = track.to_string();
            self.heard = 0.0;
        }
        let before = self.heard;
        self.heard += step;
        if before < COUNT_AFTER && self.heard >= COUNT_AFTER {
            self.data.tracks += 1;
        }

        let today = day_of(&now);
        if self.data.last_day.as_deref() != Some(&today) {
            let yesterday = now.date_naive().checked_sub_days(Days::new(1)).map(|d| format!("{}-{}-{}", d.year(), d.month(), d.day()));
            self.data.streak = if self.data.last_day == yesterday { self.data.streak + 1 } else { 1 };
            self.data.best_streak = self.data.best_streak.max(self.data.streak);
            self.data.last_day = Some(today);
        }
        self.check()
    }

    pub fn see_wallpaper(&mut self, key: &str) -> Vec<String> {
        if !self.data.wallpapers.iter().any(|w| w == key) {
            self.data.wallpapers.push(key.to_string());
        }
        self.check()
    }

    pub fn catch_signal(&mut self) -> Vec<String> {
        self.data.signals += 1;
        self.check()
    }

    /// Надевает или снимает. Закрытый предмет надеть нельзя
    pub fn toggle(&mut self, id: &str) {
        if !self.data.unlocked.iter().any(|x| x == id) {
            return;
        }
        match self.data.worn.iter().position(|x| x == id) {
            Some(at) => { self.data.worn.remove(at); }
            None => self.data.worn.push(id.to_string()),
        }
    }

    pub fn view(&self, fresh: &[String]) -> Value {
        let values: serde_json::Map<String, Value> = ITEMS.iter().map(|i| (i.id.clone(), self.value(&i.stat).into())).collect();
        json!({ "unlocked": self.data.unlocked, "worn": self.data.worn, "values": values, "fresh": fresh })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    const NIGHT: Option<[u32; 2]> = Some([0, 6]);
    fn day(month: u32, d: u32) -> DateTime<Local> {
        Local.with_ymd_and_hms(2026, month, d, 12, 0, 0).unwrap()
    }
    fn listen(p: &mut Progress, track: &str, seconds: u32) -> Vec<String> {
        (0..seconds / 5).flat_map(|_| p.listen(track, 5.0, NIGHT, day(12, 1))).collect()
    }

    #[test]
    fn track_counts_once_after_30_seconds() {
        let mut p = Progress::default();
        listen(&mut p, "a", 25);
        assert_eq!(p.data.tracks, 0);
        listen(&mut p, "a", 600);
        assert_eq!(p.data.tracks, 1);
    }

    #[test]
    fn tenth_track_gives_bolt() {
        let mut p = Progress::default();
        let fresh: Vec<String> = (0..12).flat_map(|i| listen(&mut p, &format!("t{i}"), 40)).collect();
        assert_eq!(fresh, ["bolt"]);
        assert_eq!(p.data.worn, ["bolt"]);
        p.toggle("bolt");
        assert!(p.data.worn.is_empty());
        p.toggle("gold");
        assert!(p.data.worn.is_empty(), "закрытый предмет надеть нельзя");
    }

    #[test]
    fn computer_sleep_adds_no_hours() {
        let mut p = Progress::default();
        p.listen("a", 8.0 * 3600.0, NIGHT, day(12, 1));
        assert!(p.data.seconds <= 10.0);
    }

    #[test]
    fn streak_grows_breaks_and_remembers() {
        let mut p = Progress::default();
        for d in [1, 2, 3, 3, 5] {
            p.listen("a", 5.0, NIGHT, day(12, d));
        }
        assert_eq!((p.data.streak, p.data.best_streak), (1, 3));
        let mut p = Progress::default();
        p.listen("a", 5.0, NIGHT, day(11, 30));
        p.listen("a", 5.0, NIGHT, day(12, 1));
        assert_eq!(p.data.streak, 2, "смена месяца");
    }

    #[test]
    fn night_hours() {
        assert!(is_night(NIGHT, 3) && !is_night(NIGHT, 6));
        assert!(is_night(Some([22, 6]), 23) && !is_night(Some([22, 6]), 12));
        assert!(!is_night(None, 3));
    }

    #[test]
    fn reads_file_of_the_old_version() {
        // Дни и поля прежней версии: серия продолжается, предметы на месте
        let old = r#"{"tracks":37,"seconds":5112.69800000001,"nightSeconds":5112.6,"wallpapers":["x"],"streak":1,"bestStreak":1,"signals":0,"lastDay":"2026-12-1","unlocked":["bolt","knobs"],"worn":["bolt"]}"#;
        let mut p = Progress::new(serde_json::from_str(old).unwrap());
        p.listen("a", 5.0, NIGHT, day(12, 2));
        assert_eq!((p.data.tracks, p.data.streak), (37, 2));
        let again: Value = serde_json::to_value(&p.data).unwrap();
        assert_eq!(again["lastDay"], "2026-12-2");
        assert_eq!(again["nightSeconds"], 5112.6);
    }

    #[test]
    fn icons_are_9_by_9() {
        for item in ITEMS.iter() {
            assert!(item.icon.len() == 9 && item.icon.iter().all(|row| row.len() == 9), "{}", item.id);
        }
    }
}
