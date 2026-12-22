//! Ищет Wallpaper Engine: Steam может стоять где угодно и иметь библиотеки на разных дисках.
use std::path::{Path, PathBuf};

/// В libraryfolders.vdf пути записаны так: "path"  "D:\\SteamLibrary"
fn libraries(text: &str) -> Vec<PathBuf> {
    let parts = |line: &str| line.split('"').map(String::from).collect::<Vec<_>>();
    text.lines().map(parts).filter(|p| p.len() >= 5 && p[1] == "path").map(|p| PathBuf::from(p[3].replace("\\\\", "\\"))).collect()
}

fn in_library(dir: &Path) -> Option<PathBuf> {
    let engine = dir.join("steamapps").join("common").join("wallpaper_engine");
    engine.join("config.json").exists().then_some(engine)
}

#[cfg(windows)]
pub fn find_wallpaper_engine() -> Option<PathBuf> {
    let registry = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).open_subkey("Software\\Valve\\Steam");
    let steam = registry.and_then(|key| key.get_value::<String, _>("SteamPath")).ok().map(|p| PathBuf::from(p.replace('/', "\\")));
    steam.into_iter().chain([PathBuf::from("C:\\Program Files (x86)\\Steam")]).find_map(|root| {
        let list = std::fs::read_to_string(root.join("steamapps").join("libraryfolders.vdf")).unwrap_or_default();
        std::iter::once(root).chain(libraries(&list)).find_map(|dir| in_library(&dir))
    })
}

#[cfg(not(windows))]
pub fn find_wallpaper_engine() -> Option<PathBuf> {
    let _ = (libraries, in_library); // на маке Wallpaper Engine не бывает
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn libraries_on_different_drives() {
        let vdf = "\"libraryfolders\"\n{\n\"0\"\n{\n\"path\"\t\t\"C:\\\\Program Files (x86)\\\\Steam\"\n\"label\"\t\t\"\"\n}\n\"1\"\n{\n\"path\"\t\t\"D:\\\\Игры\\\\Steam\"\n}\n}";
        assert_eq!(libraries(vdf), [PathBuf::from("C:\\Program Files (x86)\\Steam"), PathBuf::from("D:\\Игры\\Steam")]);
    }
}
