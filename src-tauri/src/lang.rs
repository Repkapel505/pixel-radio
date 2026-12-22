//! Язык: выбирает словарь из data и отдаёт строку по ключу.
use serde_json::{Map, Value};
use std::sync::LazyLock;

type Texts = Map<String, Value>;
static RU: LazyLock<Texts> = LazyLock::new(|| serde_json::from_str(include_str!("../../data/ru.json")).expect("data/ru.json"));
static EN: LazyLock<Texts> = LazyLock::new(|| serde_json::from_str(include_str!("../../data/en.json")).expect("data/en.json"));

pub fn texts(language: &str) -> &'static Texts {
    if language == "ru" { &RU } else { &EN }
}

pub fn text(language: &str, key: &str) -> String {
    texts(language).get(key).and_then(Value::as_str).unwrap_or(key).to_string()
}

/// chosen: "auto", "ru" или "en". Чужой язык системы получает английский
pub fn pick(chosen: &str, system: Option<&str>) -> &'static str {
    match chosen {
        "ru" => "ru",
        "en" => "en",
        _ => match system.and_then(|s| s.split(['-', '_']).next()) {
            Some(s) if s.eq_ignore_ascii_case("ru") => "ru",
            _ => "en",
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn choice_beats_system() {
        assert_eq!(pick("en", Some("ru-RU")), "en");
        assert_eq!(pick("auto", Some("ru-RU")), "ru");
        assert_eq!(pick("auto", Some("pl-PL")), "en");
        assert_eq!(pick("auto", None), "en");
    }
}
