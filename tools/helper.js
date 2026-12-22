// Собирает native/win/media-helper.exe компилятором C#, который есть в каждой Windows.
// node tools/helper.js        всегда
// node tools/helper.js --new  только если исходники новее
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

if (process.platform !== 'win32') process.exit(0);
const dir = path.join(__dirname, '..', 'native', 'win');
const target = path.join(dir, 'media-helper.exe');
const sources = ['helper.cs', 'volume.cs'].map((name) => path.join(dir, name));
const time = (file) => (fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0);
if (process.argv.includes('--new') && time(target) > Math.max(...sources.map(time))) process.exit(0);

// Радио уже запущено и держит файл: git мог просто обновить даты исходников. Старый помощник годится, запуску не мешаем
if (process.argv.includes('--new') && fs.existsSync(target)) {
  try {
    fs.closeSync(fs.openSync(target, 'r+'));
  } catch {
    console.warn('Помощник занят запущенным радио, оставляю прежний. Менял native/win: закрой радио и запусти npm run helper');
    process.exit(0);
  }
}

const windows = process.env.SystemRoot ?? 'C:\\Windows';
const net = path.join(windows, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const references = [
  path.join(net, 'System.Runtime.dll'),
  ...['Windows.Foundation', 'Windows.Media', 'Windows.Storage'].map((name) => path.join(windows, 'System32', 'WinMetadata', `${name}.winmd`)),
];
execFileSync(path.join(net, 'csc.exe'), [
  '/nologo', '/target:exe', '/optimize+', '/codepage:65001', `/out:${target}`, ...references.map((file) => `/r:${file}`), ...sources,
], { stdio: 'inherit' });
console.log(`Готово: ${target}, ${Math.round(fs.statSync(target).size / 1024)} КБ`);
