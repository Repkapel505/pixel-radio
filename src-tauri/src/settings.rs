//! Настройки: значения по умолчанию и проверка всего, что пришло из файла или окна настроек.
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;

pub const MODELS: [&str; 6] = ["auto", "boombox", "tube", "walkie", "tv", "player"];
const HOTKEYS: [(&str, &str); 6] = [
    ("toggle", "Control+Alt+P"),
    ("next", "Control+Alt+."),
    ("prev", "Control+Alt+,"),
    ("louder", "Control+Alt+="),
    ("quieter", "Control+Alt+-"),
    ("show", "Control+Alt+R"),
];

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub language: String,             // auto: как в системе, ru, en
    pub model: String,
    pub sensitivity: f64,             // отклик на музыку, 0.3 … 4
    pub note_every_seconds: [f64; 2], // пауза между нотами, от и до
    pub hiss: f64,                    // громкость шипения при смене трека, 0 … 0.1
    pub calm: bool,                   // без помех и красного сигнала
    pub night: Option<[u32; 2]>,      // часы ночного режима
    pub signal_once_in: u32,          // редкое событие: раз в столько треков, 0 выключает
    pub only_one: bool,               // новый источник ставит прежний на паузу
    pub always_on_top: bool,
    pub hide_in_games: bool,          // прятаться, когда игра или видео на весь экран
    pub check_updates: bool,          // раз в сутки спрашивать GitHub о новой версии
    pub wallpaper_source: String,     // auto: Wallpaper Engine, если запущен; system: всегда обои системы
    pub wallpaper_engine_path: Option<String>, // None: найти самим
    pub hotkeys: BTreeMap<String, String>,
}

fn number(value: Option<&Value>, min: f64, max: f64, fallback: f64) -> f64 {
    value.and_then(Value::as_f64).map_or(fallback, |n| n.clamp(min, max))
}

fn one_of(value: Option<&Value>, allowed: &[&str]) -> String {
    value.and_then(Value::as_str).filter(|v| allowed.contains(v)).unwrap_or(allowed[0]).to_string()
}

fn night(value: Option<&Value>) -> Option<[u32; 2]> {
    if value == Some(&Value::Null) {
        return None;
    }
    let hours: Vec<u64> = value.and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_u64).filter(|h| *h <= 23).collect();
    match hours[..] {
        [from, to] if from != to => Some([from as u32, to as u32]),
        _ => Some([0, 6]),
    }
}

impl Settings {
    /// Берёт из JSON только то, что похоже на правду, остальное по умолчанию
    pub fn clean(input: &Value) -> Self {
        let pause = input.get("noteEverySeconds");
        let from = number(pause.and_then(|p| p.get(0)), 0.2, 120.0, 1.5);
        let to = number(pause.and_then(|p| p.get(1)), 0.2, 120.0, 5.0);
        let keys = input.get("hotkeys");
        Settings {
            language: one_of(input.get("language"), &["auto", "ru", "en"]),
            model: one_of(input.get("model"), &MODELS),
            sensitivity: number(input.get("sensitivity"), 0.3, 4.0, 1.5),
            note_every_seconds: [from, to.max(from)],
            hiss: number(input.get("hiss"), 0.0, 0.1, 0.02),
            calm: input.get("calm") == Some(&Value::Bool(true)),
            night: night(input.get("night")),
            signal_once_in: number(input.get("signalOnceIn"), 0.0, 100_000.0, 100.0).round() as u32,
            only_one: input.get("onlyOne") != Some(&Value::Bool(false)),
            always_on_top: input.get("alwaysOnTop") != Some(&Value::Bool(false)),
            hide_in_games: input.get("hideInGames") != Some(&Value::Bool(false)),
            check_updates: input.get("checkUpdates") != Some(&Value::Bool(false)),
            wallpaper_source: one_of(input.get("wallpaperSource"), &["auto", "system"]),
            wallpaper_engine_path: input.get("wallpaperEnginePath").and_then(Value::as_str).filter(|p| !p.is_empty()).map(String::from),
            hotkeys: HOTKEYS
                .iter()
                .map(|(action, usual)| {
                    let own = keys.and_then(|k| k.get(action)).and_then(Value::as_str);
                    (action.to_string(), own.unwrap_or(usual).to_string())
                })
                .collect(),
        }
    }

    /// Накладывает правку из окна настроек
    pub fn patched(&self, patch: &Value) -> Self {
        let mut all = serde_json::to_value(self).unwrap_or_default();
        if let (Some(all), Some(patch)) = (all.as_object_mut(), patch.as_object()) {
            all.extend(patch.clone());
        }
        Settings::clean(&all)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn junk_gives_defaults() {
        let base = Settings::clean(&json!({}));
        for junk in [json!(null), json!(5), json!("x"), json!([]), json!({ "sensitivity": "много", "noteEverySeconds": 3, "night": [5], "hotkeys": 7, "model": "toString" })] {
            assert_eq!(Settings::clean(&junk), base);
        }
    }

    #[test]
    fn numbers_are_clamped() {
        let s = Settings::clean(&json!({ "sensitivity": 99, "hiss": -1, "noteEverySeconds": [10, 2] }));
        assert_eq!((s.sensitivity, s.hiss, s.note_every_seconds), (4.0, 0.0, [10.0, 10.0]));
    }

    #[test]
    fn null_turns_night_off_and_empty_turns_key_off() {
        let s = Settings::clean(&json!({ "night": null, "hotkeys": { "next": "" } }));
        assert_eq!(s.night, None);
        assert_eq!(s.hotkeys["next"], "");
        assert_eq!(s.hotkeys["toggle"], "Control+Alt+P");
    }

    #[test]
    fn patch_keeps_the_rest() {
        let s = Settings::clean(&json!({ "night": [22, 6], "model": "tube", "calm": true }));
        assert_eq!(s.patched(&json!({})), s);
        let next = s.patched(&json!({ "model": "walkie", "night": null }));
        assert_eq!((next.model.as_str(), next.night, next.calm), ("walkie", None, true));
    }

    #[test]
    fn reads_file_of_the_old_version() {
        let old = r#"{"language":"auto","model":"walkie","sensitivity":2,"noteEverySeconds":[1.5,5],"hiss":0.02,"calm":false,"night":[0,6],"signalOnceIn":100,"onlyOne":true,"alwaysOnTop":true,"wallpaperSource":"auto","wallpaperEnginePath":null,"hotkeys":{"toggle":"Control+Alt+P"}}"#;
        let s = Settings::clean(&serde_json::from_str(old).unwrap());
        assert_eq!((s.model.as_str(), s.sensitivity, s.night), ("walkie", 2.0, Some([0, 6])));
        assert!(s.hide_in_games && s.check_updates);
    }
}
