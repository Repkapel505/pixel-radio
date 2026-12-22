// Снимки радио для проверки: npx electron tools/shot.js <папка> <секунды через запятую>
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const [dir = 'shots', times = '4'] = process.argv.slice(2);
fs.mkdirSync(dir, { recursive: true });
// Отдельный профиль: не мешает уже запущенному радио
// Снимок иногда срывается, когда окно перекрыто другим: пробуем до пяти раз
async function capture(win) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await capture(win);
    } catch (error) {
      if (attempt === 5) throw error;
      await new Promise((done) => setTimeout(done, 200));
    }
  }
}

app.setPath('userData', path.join(app.getPath('temp'), `pixel-radio-shot-${process.pid}`));
app.on('browser-window-created', (_event, win) => {
  win.webContents.on('console-message', (e) => console.log(`[${e.level}] ${e.message} ${e.sourceId}:${e.lineNumber}`));
  win.webContents.on('did-finish-load', async () => {
    const begin = Date.now();
    for (const second of times.split(',').map(Number)) {
      await new Promise((done) => setTimeout(done, Math.max(0, second * 1000 - (Date.now() - begin))));
      fs.writeFileSync(path.join(dir, `${second}.png`), (await win.webContents.capturePage()).toPNG());
    }
    app.quit();
  });
});
require('../src/main.js');
