// Снимки радио и окна настроек для проверки: npx electron tools/shot.js <папка> <секунды через запятую> <язык> <mac>
const { app, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const [dir = 'shots', times = '4', language = 'auto', look] = process.argv.slice(2);
fs.mkdirSync(dir, { recursive: true });
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// Снимок иногда срывается, когда окно перекрыто другим: пробуем до пяти раз
async function capture(win, name) {
  for (let attempt = 1; ; attempt++) {
    try {
      const image = await win.webContents.capturePage();
      if (image.isEmpty()) throw new Error('пустой снимок');
      fs.writeFileSync(path.join(dir, `${name}.png`), image.toPNG());
      return;
    } catch (error) {
      if (attempt === 5) throw error;
      await pause(200);
    }
  }
}

// Отдельный профиль: не мешает уже запущенному радио
app.setPath('userData', path.join(app.getPath('temp'), `pixel-radio-shot-${process.pid}`));
fs.mkdirSync(app.getPath('userData'), { recursive: true });
fs.writeFileSync(path.join(app.getPath('userData'), 'settings.json'), JSON.stringify({ language }));
let radio;
app.on('browser-window-created', (_event, win) => {
  win.webContents.on('console-message', (e) => console.log(`[${e.level}] ${e.message} ${e.sourceId}:${e.lineNumber}`));
  if (radio) return; // это уже окно настроек
  radio = win;
  win.webContents.once('did-finish-load', async () => {
    const begin = Date.now();
    for (const second of times.split(',').map(Number)) {
      await pause(Math.max(0, second * 1000 - (Date.now() - begin)));
      await capture(win, second);
    }
    const opened = new Promise((done) => app.once('browser-window-created', (_e, next) => done(next)));
    await win.webContents.executeJavaScript('window.radio.openSettings()');
    const settings = await opened;
    settings.setBounds({ x: 40, y: 40 });
    await pause(1500);
    await capture(settings, 'settings-1');
    await settings.webContents.executeJavaScript('scrollTo(0, 9999)');
    await pause(300);
    await capture(settings, 'settings-2');
    // Меняем настройки так же, как рукой, и смотрим, дошло ли до радио
    console.log(JSON.stringify(await settings.webContents.executeJavaScript(`(async () => {
      const wait = () => new Promise((done) => setTimeout(done, 250));
      const set = (id, value, type = 'change') => { const el = document.getElementById(id); el[el.type === 'checkbox' ? 'checked' : 'value'] = value; el.dispatchEvent(new Event(type)); };
      set('model', 'walkie'); set('sensitivity', 3, 'input'); set('calm', true); set('alwaysOnTop', false); set('nightOn', false);
      await wait();
      const field = document.getElementById('key-toggle');
      field.focus(); await wait();
      const asked = field.value;
      field.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' })); await wait();
      const single = field.value;
      field.dispatchEvent(new KeyboardEvent('keydown', { code: 'F9', ctrlKey: true, shiftKey: true })); await wait();
      return { asked, single, now: field.value, settings: (await radio.settings()).settings };
    })()`)));
    console.log('поверх окон:', win.isAlwaysOnTop());
    console.log('файл:', fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8').length, 'символов');
    await pause(500);
    await capture(win, 'changed');
    // Другой язык на ходу: оба окна загружаются заново
    const other = (await win.webContents.executeJavaScript('radio.init()')).language === 'ru' ? 'en' : 'ru';
    await settings.webContents.executeJavaScript(`void radio.changeSettings({ language: '${other}' })`);
    await pause(3000);
    await capture(win, 'other-language');
    await capture(settings, 'other-settings');
    await win.webContents.executeJavaScript("document.getElementById('bagButton').click(); document.getElementById('item-skull').focus()");
    await pause(300);
    await capture(win, 'other-bag');
    await win.webContents.executeJavaScript("document.getElementById('hide').focus({ focusVisible: true })");
    await win.webContents.executeJavaScript("document.getElementById('size').click()");
    await pause(700);
    await capture(win, 'other-mini');
    app.quit();
  });
});
// Примерка вида для macOS на Windows: окнам говорим, что мы на маке, остальное не трогаем
if (look === 'mac') {
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => handle(channel, async (...args) => {
    const answer = await fn(...args);
    return answer?.platform ? { ...answer, platform: 'darwin' } : answer;
  });
}
require('../src/main.js');
