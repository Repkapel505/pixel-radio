// Узнаёт, какие обои сейчас на экране: Wallpaper Engine или обычные. Только читает, ничего не меняет.
const { nativeImage } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { findWallpaperEngine } = require('./steam');

const POLL_MS = process.platform === 'darwin' ? 10_000 : 1500;
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' };

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const stamp = (file) => { const { mtimeMs, size } = fs.statSync(file); return `${file}|${mtimeMs}|${size}`; };
const run = (file, args) => new Promise((done, fail) => {
  execFile(file, args, { timeout: 15_000 }, (error, out) => (error ? fail(error) : done(out.trim())));
});

// ---------- Wallpaper Engine ----------
// project.json лежит рядом с обоями или на пару папок выше
function findProject(file) {
  let dir = path.dirname(file);
  for (let i = 0; i < 3; i++) {
    if (fs.existsSync(path.join(dir, 'project.json'))) return dir;
    dir = path.dirname(dir);
  }
  return null;
}

function readEngine(root) {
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
  const title = project.title ?? 'без названия';
  return { key: title, title, image: `data:${mime};base64,${fs.readFileSync(preview).toString('base64')}` };
}

// ---------- Обычные обои ----------
// Windows сама держит копию текущих обоев в этом файле, без расширения
const windowsFile = () => path.join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper');

// Без разрешений: спрашиваем рабочий стол напрямую, а не через «Системные события»
const MAC_SCRIPT = "ObjC.import('AppKit'); ObjC.unwrap($.NSWorkspace.sharedWorkspace.desktopImageURLForScreen($.NSScreen.mainScreen).path)";
const macFile = () => run('osascript', ['-l', 'JavaScript', '-e', MAC_SCRIPT]);

async function readSystem(file) {
  let image;
  if (process.platform === 'darwin') {
    // На маке обои часто в HEIC, его Chromium не открывает. sips есть в каждой macOS
    const copy = path.join(os.tmpdir(), `pixel-radio-${process.pid}.jpg`);
    await run('sips', ['-s', 'format', 'jpeg', '-Z', '512', file, '--out', copy]);
    image = nativeImage.createFromPath(copy);
    fs.rmSync(copy, { force: true });
  } else {
    image = nativeImage.createFromBuffer(fs.readFileSync(file));
  }
  if (image.isEmpty()) return null;
  const small = image.resize({ width: 512 });
  return { key: stamp(file), title: 'с рабочего стола', image: `data:image/jpeg;base64,${small.toJPEG(85).toString('base64')}` };
}

// getSettings(): текущие настройки. onChange(обои или null)
function createWallpaper(getSettings, onChange) {
  let engineRuns = null; // null: ещё не знаем, верим, что запущен
  let folder = null;
  let last;
  let busy = false;
  let started = false;

  async function pick() {
    const { wallpaperSource, wallpaperEnginePath } = getSettings();
    const root = wallpaperEnginePath ?? folder;
    if (wallpaperSource === 'auto' && engineRuns !== false && root && fs.existsSync(path.join(root, 'config.json'))) {
      return { mark: stamp(path.join(root, 'config.json')), read: () => readEngine(root) };
    }
    const file = process.platform === 'darwin' ? await macFile() : windowsFile();
    return fs.existsSync(file) ? { mark: stamp(file), read: () => readSystem(file) } : { mark: 'none', read: () => null };
  }

  async function update() {
    if (busy) return;
    busy = true;
    try {
      const { mark, read } = await pick();
      if (mark !== last) {
        const wallpaper = await read();
        last = mark;
        onChange(wallpaper);
      }
    } catch (error) {
      // Файл могли читать в момент записи: оставляем прошлые цвета и пробуем снова
      console.warn('Обои не прочитались:', error.message);
    }
    busy = false;
  }

  return {
    async start() {
      folder = await findWallpaperEngine();
      started = true;
      await update();
      setInterval(update, POLL_MS);
    },
    engine(runs) {
      engineRuns = runs;
      if (started) update(); // раньше папка ещё не найдена, и мелькнули бы обычные обои
    },
    update,
    folder: () => getSettings().wallpaperEnginePath ?? folder,
  };
}

module.exports = { createWallpaper };
