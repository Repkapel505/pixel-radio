// Ищет Wallpaper Engine: Steam может стоять где угодно и иметь библиотеки на разных дисках.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join('steamapps', 'common', 'wallpaper_engine');

// В libraryfolders.vdf пути записаны так: "path"  "D:\\SteamLibrary"
const parseLibraries = (text) => [...text.matchAll(/"path"\s+"([^"]+)"/g)].map(([, dir]) => dir.replaceAll('\\\\', '\\'));

const steamFromRegistry = () => new Promise((done) => {
  execFile('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true }, (error, out) => {
    done(error ? null : /SteamPath\s+REG_SZ\s+(.+)/.exec(out)?.[1].trim() ?? null);
  });
});

async function findWallpaperEngine() {
  if (process.platform !== 'win32') return null;
  const roots = [await steamFromRegistry(), 'C:\\Program Files (x86)\\Steam'].filter(Boolean);
  for (const root of roots) {
    let libraries = [];
    try {
      libraries = parseLibraries(fs.readFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8'));
    } catch { /* файла нет: хватит самой папки Steam */ }
    const found = [root, ...libraries].map((dir) => path.join(dir, APP)).find((dir) => fs.existsSync(path.join(dir, 'config.json')));
    if (found) return found;
  }
  return null;
}

module.exports = { findWallpaperEngine, parseLibraries };
