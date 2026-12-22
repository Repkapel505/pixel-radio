// Снимки и живая проверка на Windows: node tools/shot.mjs <программа> <папка> [язык]
// Радио запускается со своей папкой данных, окна видим через отладочный порт WebView2.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [program, dir = 'shots', language = 'auto'] = process.argv.slice(2);
const PORT = 9378;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-radio-shot-'));
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ language, onlyOne: false }));
fs.writeFileSync(path.join(data, 'window.json'), JSON.stringify({ x: 40, y: 40, mini: false }));
const child = spawn(program, [], { stdio: 'inherit', env: { ...process.env, PIXEL_RADIO_DATA: data, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` } });
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const read = (name) => JSON.parse(fs.readFileSync(path.join(data, name), 'utf8'));

async function connect(page) {
  for (let i = 0; i < 60; i++) {
    const pages = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => []);
    const found = pages.find((p) => p.type === 'page' && p.url.includes('settings.html') === (page === 'settings.html'));
    if (found) {
      const socket = new WebSocket(found.webSocketDebuggerUrl);
      await new Promise((done) => { socket.onopen = done; });
      const waiting = new Map();
      let last = 0;
      socket.onmessage = ({ data: text }) => {
        const message = JSON.parse(text);
        if (message.method === 'Runtime.exceptionThrown') console.log('ОШИБКА В ОКНЕ', message.params.exceptionDetails.exception?.description);
        if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') console.log('КОНСОЛЬ', JSON.stringify(message.params.args.map((a) => a.value)));
        waiting.get(message.id)?.(message.result);
      };
      const call = (method, params = {}) => new Promise((done) => { waiting.set(++last, done); socket.send(JSON.stringify({ id: last, method, params })); });
      await call('Runtime.enable');
      await call('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
      return {
        run: async (expression) => { const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? `ОШИБКА ${r.exceptionDetails.exception?.description}` : r.result.value; },
        shot: async (name) => fs.writeFileSync(path.join(dir, `${name}.png`), Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64')),
      };
    }
    await pause(300);
  }
  throw new Error(`нет окна ${page}`);
}

try {
  const radio = await connect('index.html');
  await pause(4000);
  await radio.shot('radio');
  console.log('сессии:', JSON.stringify(await radio.run('radio.init().then((s) => s.sessions.map(({ id, playing, volume, duration }) => ({ id, playing, volume, duration })))')));
  console.log('клавиши заняты:', JSON.stringify(await radio.run('radio.init().then((s) => s.busyKeys)')));
  await radio.run('radio.openSettings()');
  const settings = await connect('settings.html');
  await pause(1500);
  await settings.shot('settings');
  console.log('папка:', await settings.run("document.getElementById('folder').textContent"));
  await settings.run("(() => { const e = document.getElementById('model'); e.value = 'tube'; e.dispatchEvent(new Event('change')); })()");
  await pause(800);
  await radio.shot('tube');
  console.log('в файле модель:', read('settings.json').model);
  await radio.run("document.getElementById('size').click()");
  await pause(1200);
  await radio.shot('mini');
  console.log('мини:', await radio.run('`${innerWidth}×${innerHeight}`'), JSON.stringify(read('window.json')));
  await radio.run("document.getElementById('size').click()");
  await pause(800);
  console.log('назад:', await radio.run('`${innerWidth}×${innerHeight}`'));
  const other = (await radio.run('document.documentElement.lang')) === 'ru' ? 'en' : 'ru';
  await settings.run(`void radio.changeSettings({ language: '${other}' })`);
  await pause(3000);
  console.log('язык:', await radio.run('document.documentElement.lang'), '|', await settings.run('document.title'));
  await radio.run("document.getElementById('bagButton').click()");
  await pause(500);
  await radio.shot('bag');
} catch (error) {
  console.error('ПРОВАЛ:', error.message);
  process.exitCode = 1;
}
const closed = new Promise((done) => child.once('exit', () => done('закрылась')));
spawnSync('taskkill', ['/PID', String(child.pid)]);
console.log(await Promise.race([closed, pause(6000).then(() => 'НЕ ЗАКРЫЛАСЬ')]));
child.kill();
