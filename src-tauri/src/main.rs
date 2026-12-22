// Без чёрного окна консоли в готовой программе
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod audio;
mod check;
mod commands;
mod hotkeys;
mod journal;
mod lang;
mod media;
mod only_one;
mod photo;
mod progress;
mod settings;
mod shy;
mod sleep;
mod steam;
mod store;
mod tray;
mod updates;
mod wallpaper;
mod windows_ui;

fn main() {
    app::run();
}
