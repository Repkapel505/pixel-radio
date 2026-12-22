//! Файлы пользователя: настройки, прогресс, дневник. Папка та же, что у прежней версии, поэтому всё переедет само.
use serde::{de::DeserializeOwned, Serialize};
use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;

/// Для проверок можно подставить свою папку, тогда настоящее радио не заденем
pub fn own_folder() -> Option<PathBuf> {
    std::env::var_os("PIXEL_RADIO_DATA").map(PathBuf::from)
}

pub struct Store(PathBuf);

impl Store {
    pub fn new(system: PathBuf) -> Self {
        let dir = own_folder().unwrap_or(system.join("pixel-radio"));
        let _ = fs::create_dir_all(&dir);
        Store(dir)
    }

    /// Сначала пишем рядом, потом подменяем: если свет моргнёт посреди записи, файл уцелеет
    pub fn save(&self, name: &str, data: &impl Serialize) {
        let draft = self.0.join(format!("{name}.tmp"));
        let result = serde_json::to_vec(data).map_err(std::io::Error::from).and_then(|text| fs::write(&draft, text)).and_then(|_| fs::rename(&draft, self.0.join(name)));
        if let Err(error) = result {
            eprintln!("{name} не сохранился: {error}");
        }
    }

    pub fn load<T: DeserializeOwned + Default>(&self, name: &str) -> T {
        let file = self.0.join(name);
        let text = match fs::read(&file) {
            Ok(text) => text,
            Err(error) if error.kind() == ErrorKind::NotFound => return T::default(),
            Err(_) => Vec::new(),
        };
        serde_json::from_slice(&text).unwrap_or_else(|_| {
            // Файл испорчен: откладываем копию, а не затираем
            let _ = fs::copy(&file, self.0.join(format!("{name}.broken")));
            T::default()
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn broken_file_is_kept_aside() {
        let dir = std::env::temp_dir().join(format!("pixel-radio-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let store = Store::new(dir.clone());
        let place = dir.join("pixel-radio");
        store.save("a.json", &vec![1, 2]);
        assert_eq!(store.load::<Vec<i32>>("a.json"), [1, 2]);
        fs::write(place.join("a.json"), "{oops").unwrap();
        assert!(store.load::<Vec<i32>>("a.json").is_empty());
        assert_eq!(fs::read_to_string(place.join("a.json.broken")).unwrap(), "{oops");
        fs::remove_dir_all(&dir).unwrap();
    }
}
