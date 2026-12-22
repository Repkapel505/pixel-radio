// Узнаёт, какие обои сейчас стоят в Wallpaper Engine. Только читает, ничего там не меняет.
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_PATH = 'C:/Program Files (x86)/Steam/steamapps/common/wallpaper_engine';
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' };

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

// project.json лежит рядом с обоями или на пару папок выше
function findProject(file) {
  let dir = path.dirname(file);
  for (let i = 0; i < 3; i++) {
    if (fs.existsSync(path.join(dir, 'project.json'))) return dir;
    dir = path.dirname(dir);
  }
  return null;
}

function readWallpaper(root) {
  const config = readJson(path.join(root, 'config.json'));
  // Настройки лежат под именем пользователя Windows
  const profiles = [config[process.env.USERNAME], ...Object.values(config)];
  const selected = profiles.map((p) => p?.general?.wallpaperconfig?.selectedwallpapers).find(Boolean);
  const file = Object.values(selected ?? {}).find((w) => w?.file)?.file;
  const dir = file && findProject(file);
  if (!dir) return null;

  const project = readJson(path.join(dir, 'project.json'));
  const preview = path.join(dir, project.preview ?? 'preview.jpg');
  const mime = MIME[path.extname(preview).toLowerCase()];
  if (!mime || !fs.existsSync(preview)) return null;
  return {
    title: project.title ?? 'без названия',
    image: `data:${mime};base64,${fs.readFileSync(preview).toString('base64')}`,
  };
}

function watchWallpaper(root, onChange) {
  const folder = root ?? DEFAULT_PATH;
  let last;
  const update = () => {
    let wallpaper;
    try {
      wallpaper = readWallpaper(folder);
    } catch (error) {
      // Файл могли читать в момент записи: оставляем прошлые цвета, следующая правка нас разбудит
      console.warn('Обои не прочитались:', error.message);
      return;
    }
    const key = wallpaper && wallpaper.title + wallpaper.image.length;
    if (key === last) return;
    last = key;
    onChange(wallpaper);
  };
  update();
  fs.watchFile(path.join(folder, 'config.json'), { interval: 1500 }, update);
}

module.exports = { watchWallpaper };
