//! Дневник эфира: что играло и что играло чаще всего.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const WEEK_MS: i64 = 7 * 24 * 3600 * 1000;
const KEEP: usize = 2000; // больше записей не храним

#[derive(Clone, Deserialize, Serialize)]
pub struct Entry {
    pub at: i64,
    pub title: String,
    #[serde(default)]
    pub artist: String,
}

#[derive(Default)]
pub struct Journal {
    pub entries: Vec<Entry>,
}

impl Journal {
    pub fn add(&mut self, title: &str, artist: &str, now: i64) {
        if title.is_empty() {
            return;
        }
        self.entries.push(Entry { at: now, title: title.into(), artist: artist.into() });
        let extra = self.entries.len().saturating_sub(KEEP);
        self.entries.drain(..extra);
    }

    pub fn view(&self, now: i64) -> Value {
        let mut top: Vec<(&Entry, u32)> = Vec::new();
        for entry in self.entries.iter().filter(|e| now - e.at <= WEEK_MS) {
            match top.iter_mut().find(|(e, _)| e.title == entry.title && e.artist == entry.artist) {
                Some((_, count)) => *count += 1,
                None => top.push((entry, 1)),
            }
        }
        top.sort_by_key(|(_, count)| std::cmp::Reverse(*count));
        json!({
            "recent": self.entries.iter().rev().take(20).collect::<Vec<_>>(),
            "top": top.iter().take(10).map(|(e, count)| json!({ "title": e.title, "artist": e.artist, "count": count })).collect::<Vec<_>>(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recent_first_and_week_top() {
        let mut j = Journal::default();
        j.add("Старая", "", 0);
        for (i, title) in ["А", "Б", "А"].iter().enumerate() {
            j.add(title, "x", WEEK_MS + 10 + i as i64);
        }
        j.add("", "без названия", WEEK_MS);
        let view = j.view(WEEK_MS + 20);
        assert_eq!(view["recent"][0]["title"], "А");
        assert_eq!(view["recent"].as_array().unwrap().len(), 4);
        assert_eq!(view["top"], json!([{ "title": "А", "artist": "x", "count": 2 }, { "title": "Б", "artist": "x", "count": 1 }]));
    }

    #[test]
    fn keeps_only_the_last_2000() {
        let mut j = Journal::default();
        for i in 0..2005 {
            j.add("т", "", i);
        }
        assert_eq!((j.entries.len(), j.entries[0].at), (2000, 5));
    }
}
