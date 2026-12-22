# PS1 Style Radio

[Русский](README.ru.md)

An old radio for your desktop, shown like an item you'd examine in a PS1 horror game.
It takes its colors from your wallpaper and controls whatever is already playing in Spotify or your browser.

![Three radio models change color to match the wallpaper while notes fly out to the beat](assets/radio.gif)

*The wallpapers, tracks and covers in this GIF were made up for the demo.*

## Install

Download the installer from the [latest release](https://github.com/Repkapel505/ps1-style-radio/releases/latest).

**Windows 10 and 11.** Download `PS1-Style-Radio-…-Windows-setup.exe` (about 2 MB) and double-click it. The radio installs itself and puts a shortcut on your desktop.
Windows will warn about an unknown publisher, because the app isn't signed (certificates cost money). Click "More info", then "Run anyway".

**macOS 14.2 or newer** (moving to the beat needs 14.6)**.** One `.dmg` works on both Apple silicon and Intel. Open it and drag the radio to Applications.
macOS will block the first launch: go to System Settings, Privacy & Security, and click "Open Anyway" near the bottom.
It will then ask about audio and about controlling Spotify or Music. Without the first, the radio can't move to the beat. Without the second, it can't see your tracks.

## Privacy

- The radio listens to your computer's sound so it can move to the beat. It doesn't record or send anything.
- Track counts, the radio log and settings stay on your computer, in `%APPDATA%\pixel-radio` or `~/Library/Application Support/pixel-radio`.
- At launch and once a day the radio asks GitHub whether there is a new version. You can turn this off in the settings. It sends nothing about you or your music.
- On macOS it also downloads the current track's cover from Spotify's servers.

## Features

- **Wallpaper.** The casing, window and notes take their colors from your current wallpaper. Dark wallpapers give you a worn casing, bright ones a nearly new one.
- **Playback.** The radio doesn't play music itself. It controls what's already playing: previous, pause, next, volume. The needle on the dial shows your place in the track.
- **One source at a time.** Play something in the browser and Spotify pauses, and vice versa. You can turn this off.
- **Moves to the beat.** Bass pushes the speakers, vocals and guitars light up the dial, cymbals shake the antenna, and notes fly out on the beat.
- **Track changes.** The air fills with static, the needle hunts for the signal, and then the cover appears on the cassette.
- **Five models.** Boombox, tube radio, walkie-talkie, television and cassette player. The radio picks one to match your wallpaper, or you can choose.
- **Spotify modes.** Shuffle and repeat buttons sit next to the volume. On shuffle the needle jumps around and the radio rolls itself like a die on every new track. On repeat the notes come back like a boomerang. On repeat one the radio gets stuck like a record. When the Spotify DJ talks, it puts on headphones and goes ON AIR. Paused, it snores. Browsers don't report these modes, so the buttons are hidden there.
- **Inventory.** You earn items by listening and by playing with the radio. Click one to put it on or take it off.
- **You can break it.** A quick click on the casing is a hit. Hits leave cracks, and the fifteenth one breaks the radio, each model in its own way. Seven more hits fix it. Your music keeps playing, and a restart makes the radio whole again.
- **Radio log.** Your last 20 tracks and the week's top. Click a row to copy the name.
- **Photo.** The camera button takes a picture of your radio with the track, cover and items. It goes to Pictures/PS1 Style Radio and to the clipboard, ready to paste into a chat.
- **Sleep timer.** 15, 30, 60 or 90 minutes. The sound fades during the last minute, then the music pauses.
- **Night mode.** The radio goes dark, the dial glows and the notes drift more slowly.
- **Mini mode and tray icon.** Shrink the radio, or hide it next to the clock.
- **Makes way for games.** On Windows the radio hides when a game or video goes full screen, and comes back afterwards. You can turn this off.
- **Hotkeys.** Ctrl+Alt (Control+Option on macOS) plus: P pause, period next, comma previous, = louder, - quieter, R show or hide.

## Settings

Click the sliders button on the radio, or right-click the tray icon. Changes apply right away. The interface is available in English and Russian.

- **Calm mode** removes the static and the red light. Turn it on if flicker is unpleasant or unsafe for you.
- **Wallpaper Engine** is found through Steam on any drive. If it isn't found, use the "Folder" button. If it isn't running, the radio uses your regular Windows wallpaper.

## Limitations

- Windows doesn't say which site is playing, so "Browser" covers SoundCloud, YouTube and everything else.
- The radio hears everything your computer plays, so game sound or Discord over your music will move the speakers too.
- Volume control works for apps that play through the default audio device.
- With several monitors, the radio uses the first one's wallpaper.
- **On macOS** the radio only sees Spotify and Music, not browsers. Music has no covers.
- **The macOS version** is younger and less tested than the Windows one. If something breaks, please open an issue.

## Development

The core is written in Rust with [Tauri](https://tauri.app), and the window is HTML with Three.js. You need Node.js, Rust and, on Windows, the Microsoft C++ Build Tools.

```
npm install
npm start
npm test
```

`npm run build` puts the installer into `src-tauri/target/release/bundle`. The macOS one has to be built on a Mac, so GitHub Actions does it.
All visible text lives in `data/en.json` and `data/ru.json`. A file-by-file overview is in the [Russian README](README.ru.md), and code comments are in Russian too.

## License

[MIT](LICENSE). Bundled: Three.js (MIT) and the Tiny5 font (OFL).
