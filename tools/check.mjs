// Проверка готовой программы: node tools/check.mjs <путь к программе>
// Запускает радио со своей пустой папкой данных, ждёт отчёт окна (src-tauri/src/check.rs) и закрывает.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [program] = process.argv.slice(2);
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-radio-check-'));
const report = path.join(data, 'report.json');
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ onlyOne: false })); // музыку на этом компьютере не трогаем
const child = spawn(program, [], { stdio: 'inherit', env: { ...process.env, PIXEL_RADIO_DATA: data, PIXEL_RADIO_REPORT: report } });
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const closed = new Promise((done) => child.once('exit', done));

try {
  for (let i = 0; i < 80 && !fs.existsSync(report); i++) {
    if (child.exitCode !== null) throw new Error(`программа закрылась сама, код ${child.exitCode}`);
    await pause(500);
  }
  if (!fs.existsSync(report)) throw new Error('окно не прислало отчёт за 40 секунд');
  await pause(200);
  const seen = JSON.parse(fs.readFileSync(report, 'utf8'));
  console.log(JSON.stringify(seen));
  if (!seen.text || !seen.font || !seen.accent) throw new Error('окно загрузилось не до конца');
  if (seen.drawn < 1000) throw new Error('радио не нарисовалось');
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid)]); else child.kill('SIGTERM');
  if (await Promise.race([closed.then(() => 'ok'), pause(8000)]) !== 'ok') throw new Error('не закрылась за 8 секунд');
  console.log('Программа запускается, рисует и закрывается');
} catch (error) {
  console.error('ПРОВАЛ:', error.message);
  process.exitCode = 1;
  child.kill();
}
