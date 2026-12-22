// Проверка собранной программы: node tools/check-packaged.mjs <путь к программе> <куда положить снимок>
// Запускает её в отдельном профиле, смотрит на окно через отладочный порт и закрывает.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [program, shot = 'shots/packaged.png'] = process.argv.slice(2);
const PORT = 9377;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-radio-check-'));
const child = spawn(program, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`], { stdio: ['ignore', 'inherit', 'inherit'] });
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function findPage() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = pages.find((p) => p.url.endsWith('/ui/index.html'));
      if (page) return page;
    } catch { /* ещё не проснулась */ }
    await pause(500);
  }
  throw new Error('окно так и не появилось');
}

try {
  const socket = new WebSocket((await findPage()).webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error('отладочный порт не отвечает')); });
  const waiting = new Map();
  const errors = [];
  let last = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? 'ошибка в окне');
    waiting.get(message.id)?.(message.result);
  };
  const call = (method, params = {}) => new Promise((done) => {
    waiting.set(++last, done);
    socket.send(JSON.stringify({ id: last, method, params }));
  });
  const run = async (expression) => (await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;

  await call('Runtime.enable');
  await pause(5000);
  const seen = await run(`(async () => {
    const start = await radio.init();
    return { text: document.getElementById('text').textContent, font: document.fonts.check('16px Tiny5'), platform: start.platform,
      sessions: start.sessions?.length, wallpaper: Boolean(start.wallpaper), packaged: (await radio.settings()).packaged };
  })()`);
  console.log(JSON.stringify(seen));
  const { data } = await call('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(path.dirname(shot), { recursive: true });
  fs.writeFileSync(shot, Buffer.from(data, 'base64'));
  if (errors.length) throw new Error(errors.join('\n'));
  if (!seen.packaged || !seen.font) throw new Error('собрано не то, что ожидали');
  const closed = new Promise((done) => child.once('exit', done));
  await run('radio.quit()');
  if (await Promise.race([closed.then(() => 'ok'), pause(8000)]) !== 'ok') throw new Error('не закрылась за 8 секунд');
  console.log('Собранная программа запускается, рисует и закрывается');
} catch (error) {
  console.error('ПРОВАЛ:', error.message);
  process.exitCode = 1;
  child.kill();
}
