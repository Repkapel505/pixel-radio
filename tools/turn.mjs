// Стенд: крутит радио на полный круг по одному градусу и ищет мерцание. Только Windows, нужен Edge.
// node tools/turn.mjs <имя картинки> "model=player&worn=all&view=full&bass=0.9&tilt=0.5&broken=1"
// worn: предметы через запятую или all. view: mini (по умолчанию) или full. Картинка ложится в shots/:
// сверху радио, под ним карта. Красное: пиксель моргнул туда-обратно, жёлтое: моргал много раз.
// Нужна папка build/ui/vendor, её делает node tools/ui.js
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const [name, query = 'model=player'] = process.argv.slice(2);
if (!name) throw new Error('Как назвать картинку? node tools/turn.mjs player "model=player"');
const root = path.join(import.meta.dirname, '..');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json' };
fs.mkdirSync(path.join(root, 'shots'), { recursive: true });

let child;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-radio-turn-'));
function finish(code) {
  if (child?.pid) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Edge ещё держит файлы, уберёт Windows */ }
  process.exit(code);
}
const server = http.createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  if (request.method === 'POST') {
    const parts = [];
    request.on('data', (part) => parts.push(part));
    request.on('end', () => {
      const body = Buffer.concat(parts);
      response.end();
      if (pathname === '/log') return console.log(name, body.toString());
      if (pathname === '/error') { console.error(name, 'ОШИБКА', body.toString()); return finish(1); }
      fs.writeFileSync(path.join(root, 'shots', `${path.basename(name)}.png`), body);
      finish(0);
    });
    return;
  }
  const file = ['ui', 'build/ui', '.'].map((dir) => path.join(root, dir, pathname)).find((f) => f.startsWith(root) && fs.existsSync(f) && fs.statSync(f).isFile());
  response.writeHead(file ? 200 : 404, { 'content-type': types[path.extname(file ?? '')] ?? 'application/octet-stream' });
  response.end(file ? fs.readFileSync(file) : '');
}).listen(0, '127.0.0.1', () => {
  const edge = path.join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe');
  child = spawn(edge, ['--headless=new', '--mute-audio', '--no-first-run', `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/tools/turn.html?${query}`], { stdio: 'ignore' });
  child.on('error', (error) => { console.error(name, 'Edge не запустился:', error.message); finish(1); });
});
setTimeout(() => { console.error(name, 'не успел за 75 секунд'); finish(1); }, 75000);
