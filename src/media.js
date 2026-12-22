// Музыка: что играет и управление. На Windows через свою программку, на маке через AppleScript.
const { app, net } = require('electron');
const { execFile, spawn } = require('node:child_process');
const path = require('node:path');
const { MAC_COMMAND, MAC_POLL } = require('./media-mac');

// Тип картинки узнаём по первым байтам: система его не всегда сообщает
const IMAGE_TYPES = { iVBOR: 'png', '/9j/': 'jpeg', UklGR: 'webp', R0lGO: 'gif', Qk: 'bmp' };
function toDataUrl(base64) {
  const start = Object.keys(IMAGE_TYPES).find((bytes) => base64.startsWith(bytes));
  return start ? `data:image/${IMAGE_TYPES[start]};base64,${base64}` : null;
}

// ---------- Windows ----------
function createWindows({ onSessions, onCover, onEngine }) {
  const helper = app.isPackaged
    ? path.join(process.resourcesPath, 'media-helper.exe')
    : path.join(__dirname, '..', 'native', 'win', 'media-helper.exe');
  let child;
  let stopped = false;

  function start() {
    child = spawn(helper, [], { windowsHide: true });
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8');
    let buffer = '';
    child.stdout.on('data', (chunk) => {
      const lines = (buffer + chunk).split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const message = JSON.parse(line);
        if (message.cover) onCover(message.cover.id, toDataUrl(message.cover.image));
        else if ('engine' in message) onEngine(message.engine);
        else onSessions(message);
      }
    });
    child.stderr.on('data', (text) => console.warn('media-helper:', String(text)));
    child.on('error', (error) => { console.warn('media-helper не запустился:', error.message); retry(); });
    child.on('exit', retry);
  }
  let waiting = false;
  function retry() {
    if (stopped || waiting) return;
    waiting = true;
    onSessions([]);
    setTimeout(() => { waiting = false; start(); }, 3000);
  }

  return {
    start,
    send: (command, id) => child?.stdin.write(`${command} ${id}\n`),
    // Программка доделает последние команды и выйдет сама
    stop() { stopped = true; child?.stdin.end(); },
  };
}

// ---------- macOS ----------
function createMac({ onSessions, onCover }) {
  const osascript = (script, args = []) => new Promise((done) => {
    execFile('osascript', ['-l', 'JavaScript', '-e', script, ...args], { timeout: 10_000 }, (error, out) => done(error ? null : out));
  });
  const covers = {};
  let stopped = false;

  async function loadCover(id, url) {
    if (covers[id] === url) return;
    covers[id] = url;
    try {
      if (!url || new URL(url).protocol !== 'https:') throw new Error('нет обложки');
      const response = await net.fetch(url);
      if (!response.ok) throw new Error(`ответ ${response.status}`);
      onCover(id, toDataUrl(Buffer.from(await response.arrayBuffer()).toString('base64')));
    } catch {
      onCover(id, null);
    }
  }

  async function poll() {
    const out = await osascript(MAC_POLL);
    if (stopped) return;
    if (out) {
      const sessions = JSON.parse(out);
      onSessions(sessions.map(({ cover, ...session }) => ({ ...session, updated: Date.now() })));
      for (const { id, cover } of sessions) loadCover(id, cover ?? '');
    }
    setTimeout(poll, 1000);
  }

  return {
    start: poll,
    send: (command, id) => osascript(MAC_COMMAND, [command, id]),
    stop() { stopped = true; },
  };
}

module.exports = { createMedia: process.platform === 'darwin' ? createMac : createWindows };
