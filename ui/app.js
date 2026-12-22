// Связывает музыку, обои и сцену.
import { createScene } from './scene.js';
import { createBeat } from './beat.js';
import { drawIcon } from './icons.js';
import { createListener } from './listen.js';
import { loadImage, makePalette } from './palette.js';
import { drawPhoto, FRAME } from './photo.js';
import { createStatic } from './static.js';
import { createText, translatePage } from './text.js';

const $ = (id) => document.getElementById(id);
const { radio } = window;
const isSpotify = (s) => /spotify/i.test(s.id);

const start = await radio.init();
const t = createText(start.texts);
translatePage(t, start.language);
await document.fonts.load("20px 'Tiny5'", 'aя');
let { settings } = start;
const mac = start.platform === 'darwin';
const reported = new Set(); // о каждом корпусе хватит сказать раз
const scene = createScene($('scene'), () => settings.noteEverySeconds, start.items, (what) => {
  if (what.startsWith('model:') && reported.has(what)) return;
  reported.add(what);
  radio.act(what);
}, () => settings.calm);
const air = createStatic(() => settings.hiss);
if (mac) {
  $('browser').textContent = 'Music';
  // Кнопки окна как на маке: слева красная закрывает, жёлтая прячет, зелёная меняет размер
  document.body.classList.add('mac');
  $('heading').before($('quit'), $('hide'), $('size'));
  $('hide').title = t('hideToMenuBar');
}

let hidden = !start.visible; // окно не знает, что его спрятали, об этом говорит программа
let sessions = [];
let picked = null; // 'spotify' | 'browser' | null = радио решает само
let notice = null;
let noticeTimer;

// Сообщение вместо названия трека, на несколько секунд
function notify(text, lasts = 5000) {
  clearTimeout(noticeTimer);
  notice = text;
  render();
  noticeTimer = setTimeout(() => { notice = null; render(); }, lasts);
}

// Своё радио ставим по выбору, иначе берём то, что звучит
function current() {
  const pool = picked ? sessions.filter((s) => isSpotify(s) === (picked === 'spotify')) : sessions;
  return pool.find((s) => s.playing) ?? pool[0] ?? null;
}

// Стрелка показывает место в треке; если его не сообщили, у каждого трека своя «частота»
function progress(session) {
  if (!session) return 0;
  if (session.duration > 0) {
    const since = session.playing ? (Date.now() - session.updated) / 1000 : 0;
    return Math.min(1, Math.max(0, (session.position + since) / session.duration));
  }
  let hash = 7;
  for (const char of session.title) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return hash / 997;
}

// ---------- Текст печатается по буквам, как в старых хоррорах ----------
let typing;
let shown;
const NOISE = '#%&*+=/?<>░▒';
const garble = (text) => text.replace(/\S/g, () => NOISE[Math.floor(Math.random() * NOISE.length)]);

function say(text) {
  if (text === shown) return;
  shown = text;
  clearInterval(typing);
  $('text').title = text;
  let length = 0;
  typing = setInterval(() => {
    // Пока в эфире помехи, вместо букв каша
    if (air.garbled()) {
      $('text').textContent = garble(text.slice(0, 70));
      return;
    }
    $('text').textContent = text.slice(0, ++length);
    if (length >= text.length) clearInterval(typing);
  }, 28);
}

// ---------- Смена трека ----------
let lastTrack = null;
function watchTrack(session) {
  if (!session?.title) return; // между треками плеер на миг отдаёт пустое название
  const track = `${session.id}|${session.title}|${session.artist}`;
  if (track === lastTrack) return;
  const first = lastTrack === null;
  lastTrack = track;
  showCover();
  if (first || hidden || settings.calm || session.dj) return; // диджея помехами не перебиваем
  if (modesOf(session).shuffle) scene.roll();
  if (settings.signalOnceIn > 0 && Math.random() * settings.signalOnceIn < 1) catchSignal();
  else if (!air.strange()) air.start();
}

// ---------- Чужая волна: редкий сигнал при смене трека ----------
const WHISPERS = Object.keys(start.texts).filter((key) => key.startsWith('whisper.'));
function catchSignal() {
  if (air.strange()) return;
  const lasts = air.signal();
  clearTimeout(noticeTimer);
  document.body.classList.add('signal');
  notice = t(WHISPERS[Math.floor(Math.random() * WHISPERS.length)]);
  noticeTimer = setTimeout(() => { notice = null; render(); }, lasts);
  setTimeout(() => {
    document.body.classList.remove('signal');
    radio.signal(); // за это дают секретный предмет
  }, lasts + 50);
}

const covers = start.covers;
let coverShown = null;
let coverImage = null;
async function showCover() {
  const src = covers[current()?.id] ?? null;
  if (src === coverShown) return;
  coverShown = src;
  const image = src && await loadImage(src).catch(() => null);
  if (src !== coverShown) return; // пока грузилась, мог начаться другой трек
  coverImage = image;
  scene.change({ cover: image });
}

function describe(session) {
  if (!session) {
    return picked === 'spotify' ? t('silentSpotify')
      : picked === 'browser' && mac ? t('silentMusic')
      : picked === 'browser' ? t('silentBrowser')
        : t('silent');
  }
  const track = `${session.title || t('unknownTrack')}\n${session.artist}`;
  return session.playing ? track : t('paused', { track });
}

function render() {
  const session = current();
  watchTrack(session);
  say(notice ?? describe(session));
  // В мини-режиме текста нет, поэтому название трека живёт в заголовке
  const mini = document.body.classList.contains('mini');
  $('heading').textContent = mini ? session?.title || t('radio') : sleepLeft ? t('sleepHeading', { minutes: sleepLeft }) : t('radio');
  document.body.classList.toggle('playing', Boolean(session?.playing));
  for (const key of document.querySelectorAll('[data-command]')) key.disabled = !session;
  const source = session ? (isSpotify(session) ? 'spotify' : 'browser') : picked;
  showVolume(session);
  showModes(session);
  for (const id of ['spotify', 'browser']) $(id).setAttribute('aria-pressed', String(source === id));
}

// ---------- Вразброс и повтор ----------
let asked = null; // что нажали мы: { id, at, shuffle?, repeat? }. Плеер подтверждает с задержкой
function modesOf(session) {
  const { shuffle = null, repeat = null } = session ?? {};
  const ours = asked && asked.id === session?.id && Date.now() - asked.at < 2000 ? asked : {};
  return { shuffle: shuffle === null ? null : ours.shuffle ?? shuffle, repeat: repeat === null ? null : ours.repeat ?? repeat };
}
function showModes(session) {
  const { shuffle, repeat } = modesOf(session);
  $('shuffle').hidden = shuffle === null; // браузер о режимах молчит, и кнопки там врали бы
  $('repeat').hidden = repeat === null;
  $('shuffle').setAttribute('aria-pressed', String(shuffle === true));
  $('shuffle').title = shuffle ? t('shuffleOn') : t('shuffleOff');
  $('repeat').setAttribute('aria-pressed', String(repeat !== null && repeat !== 'off'));
  $('repeat').classList.toggle('one', repeat === 'track');
  $('repeat').title = repeat === 'track' ? t('repeatTrack') : repeat === 'list' ? t('repeatList') : t('repeatOff');
}
function askMode(name, value) {
  const session = current();
  const { shuffle, repeat } = modesOf(session);
  asked = { shuffle, repeat, [name]: value, id: session.id, at: Date.now() };
  showModes(session);
  radio.command(`${name}:${value === true ? 'on' : value === false ? 'off' : value}`, session.id);
  setTimeout(render, 2100); // плеер мог отказать: показываем, как есть на самом деле
}
$('shuffle').onclick = () => askMode('shuffle', !modesOf(current()).shuffle);
$('repeat').onclick = () => {
  // Spotify на маке повторять один трек по просьбе программ не умеет
  const steps = mac && isSpotify(current()) ? ['off', 'list'] : ['off', 'list', 'track'];
  askMode('repeat', steps[(steps.indexOf(modesOf(current()).repeat) + 1) % steps.length]);
};

// ---------- Громкость источника ----------
const SEND_EVERY_MS = 150;
let turned = null; // что накрутили мы: { id, level, at }. Windows подтверждает с задержкой
let sending;
let loudBefore = 0.5; // куда вернуться, когда звук включат обратно

function volumeOf(session) {
  if (!session || !(session.volume >= 0)) return null; // приложения нет в микшере
  if (turned?.id === session.id && Date.now() - turned.at < 1500) return turned.level;
  return session.volume;
}

// Первое изменение уходит сразу: у спрятанного окна таймеры тормозят, а горячие клавиши должны работать
let sentAt = 0;
function pushVolume() {
  clearTimeout(sending);
  const wait = SEND_EVERY_MS - (Date.now() - sentAt);
  if (wait > 0) {
    sending = setTimeout(pushVolume, wait);
    return;
  }
  sentAt = Date.now();
  radio.volume(turned.level, turned.id);
}

function showVolume(session) {
  const volume = volumeOf(session);
  const percent = Math.round((volume ?? 0) * 100);
  $('volume').style.setProperty('--level', `${percent}%`);
  $('volume').setAttribute('aria-valuenow', percent);
  $('volume').setAttribute('aria-disabled', String(volume === null));
  $('percent').textContent = volume === null ? '--' : `${percent}%`;
  $('mute').disabled = volume === null;
  $('mute').setAttribute('aria-pressed', String(volume === 0));
}

function setVolume(value) {
  const session = current();
  if (volumeOf(session) === null) return;
  const level = Math.min(1, Math.max(0, value));
  turned = { id: session.id, level, at: Date.now() };
  showVolume(session);
  pushVolume();
}
const changeVolume = (delta) => setVolume((volumeOf(current()) ?? 0) + delta);

// ---------- Обои ----------
let dressed = {}; // текущие обои и цвета, нужны для фото
async function dress(wallpaper, announce) {
  const image = wallpaper && await loadImage(wallpaper.image);
  const palette = makePalette(image ?? new OffscreenCanvas(1, 1));
  for (const [name, value] of Object.entries(palette.css)) document.documentElement.style.setProperty(name, value);
  scene.change({ palette, image });
  dressed = { image, colors: palette.css };

  // Фон осмотра: те же обои, крупным пикселем и в темноте
  const { width, height } = $('backdrop');
  const ctx = $('backdrop').getContext('2d');
  ctx.clearRect(0, 0, width, height);
  if (image) {
    const slice = Math.min(image.height, image.width * height / width);
    ctx.globalAlpha = 0.3;
    ctx.drawImage(image, 0, (image.height - slice) * 0.3, image.width, slice, 0, 0, width, height);
    ctx.globalAlpha = 1;
  }
  if (announce && wallpaper) notify(t('newWallpaper', { title: wallpaper.system ? t('desktop') : wallpaper.title ?? t('untitled') }));
}

// ---------- Фото на память ----------
$('photo').onclick = async () => {
  $('photo').disabled = true; // двойной клик сделал бы два снимка
  const session = current();
  const saved = await radio.photo(drawPhoto({
    ...dressed,
    frame: scene.shoot(FRAME),
    cover: coverImage,
    dark: document.body.classList.contains('night'),
    title: session?.title || t('radio'),
    artist: session?.artist ?? '',
    icons: start.items.filter((item) => bag.worn.includes(item.id)).map((item) => item.icon),
  })).catch(() => 'none');
  $('photo').disabled = false;
  notify(saved === 'both' ? t('photoBoth', { keys: mac ? 'Command + V' : 'Ctrl + V' })
    : saved === 'file' ? t('photoFile')
      : saved === 'clipboard' ? t('photoClipboard') : t('photoFailed'));
};

// ---------- Инвентарь ----------
let bag = start.progress;
let looking = null; // предмет, про который сейчас текст
const nameOf = (item) => t(`item.${item.id}.name`);
const amount = (item, value) => (item.stat.toLowerCase().endsWith('seconds') ? Math.floor(value / 360) / 10 : value);

function about(item) {
  if (!item) return t('bagHint');
  if (bag.unlocked.includes(item.id)) return `${nameOf(item)}\n${t(`item.${item.id}.text`)}`;
  return t('itemProgress', { have: amount(item, bag.values[item.id]), need: amount(item, item.need), goal: t(`item.${item.id}.goal`) });
}

function drawBag() {
  for (const item of start.items) {
    const open = bag.unlocked.includes(item.id);
    const button = $(`item-${item.id}`);
    button.hidden = Boolean(item.secret) && !open; // о секретах молчим
    button.setAttribute('aria-pressed', String(bag.worn.includes(item.id)));
    button.setAttribute('aria-label', open ? nameOf(item) : t('itemLocked'));
    const ctx = button.firstChild.getContext('2d');
    ctx.clearRect(0, 0, 9, 9);
    drawIcon(ctx, item.icon, 0, 0, open ? null : '#5b6664');
  }
  $('aboutText').textContent = about(looking);
  $('lock').classList.toggle('open', !looking || bag.unlocked.includes(looking.id));
}

function openBag(open) {
  if (open) openJournal(false);
  $('bag').hidden = !open;
  $('text').hidden = open;
  $('bagButton').setAttribute('aria-pressed', String(open));
  if (open) $('bagButton').classList.remove('fresh');
}

for (const item of start.items) {
  const button = document.createElement('button');
  button.id = `item-${item.id}`;
  button.className = 'item';
  const icon = document.createElement('canvas');
  icon.width = icon.height = 9;
  button.append(icon);
  button.onmouseenter = button.onfocus = () => { looking = item; drawBag(); };
  button.onclick = () => radio.wear(item.id); // закрытые предметы главный процесс не наденет
  $('items').append(button);
}
$('bagButton').onclick = () => openBag($('bag').hidden);

radio.onProgress((data) => {
  const worn = data.worn.join();
  if (worn !== bag.worn.join()) scene.change({ worn: new Set(data.worn) });
  bag = data;
  drawBag();
  if (!data.fresh.length) return;
  const names = start.items.filter((item) => data.fresh.includes(item.id)).map(nameOf);
  if ($('bag').hidden) $('bagButton').classList.add('fresh');
  notify(t('itemFound', { names: names.join(', ') }));
});

// ---------- Дневник эфира ----------
let tab = 'recent';
async function drawJournal() {
  const rows = (await radio.journal())[tab];
  for (const id of ['recent', 'top']) $(id).setAttribute('aria-pressed', String(tab === id));
  $('rows').replaceChildren(...rows.map((row) => {
    const name = [row.title, row.artist].filter(Boolean).join(' · ');
    const button = document.createElement('button');
    const mark = document.createElement('small');
    const text = document.createElement('span');
    mark.textContent = tab === 'top' ? `×${row.count}` : new Date(row.at).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
    text.textContent = name;
    button.title = `${name}\n${t('copyHint')}`;
    button.append(mark, text);
    button.onclick = () => {
      radio.copy(name);
      text.textContent = t('copied');
      setTimeout(() => { text.textContent = name; }, 900);
    };
    const line = document.createElement('li');
    line.append(button);
    return line;
  }));
  if (rows.length) return;
  const empty = document.createElement('p');
  empty.textContent = t('journalEmpty');
  $('rows').append(empty);
}

function openJournal(open) {
  if (open) openBag(false);
  $('journal').hidden = !open;
  $('panel').classList.toggle('reading', open);
  $('journalButton').setAttribute('aria-pressed', String(open));
  if (open) drawJournal();
}
$('journalButton').onclick = () => openJournal($('journal').hidden);
for (const id of ['recent', 'top']) $(id).onclick = () => { tab = id; drawJournal(); };

// ---------- Таймер сна ----------
const SLEEP_STEPS = [15, 30, 60, 90];
let sleepLeft = start.sleep;
let sleepSet = 0;
$('sleep').onclick = () => {
  // Каждый клик даёт больше времени, после последнего шага таймер выключается
  sleepSet = sleepLeft === 0 ? SLEEP_STEPS[0] : SLEEP_STEPS[SLEEP_STEPS.indexOf(sleepSet) + 1] ?? 0;
  sleepLeft = sleepSet; // не ждём ответа, иначе быстрые клики теряются
  radio.sleep(sleepSet);
  notify(sleepSet ? t('sleepSet', { minutes: sleepSet }) : t('sleepOff'));
};
function showSleep(minutes) {
  sleepLeft = minutes;
  $('sleep').setAttribute('aria-pressed', String(minutes > 0));
  $('sleep').title = minutes ? t('sleepIn', { minutes }) : t('sleepTimer');
  render();
}
radio.onSleep(showSleep);
radio.onSettings((next) => {
  if (next.sensitivity !== settings.sensitivity) beat = createBeat(next.sensitivity);
  if (next.model !== settings.model) scene.change({ model: next.model });
  settings = next;
  $('pin').setAttribute('aria-pressed', String(next.alwaysOnTop));
});
$('gear').onclick = () => radio.openSettings();

// ---------- Ночь и помехи на фоне ----------
function isNight() {
  if (!settings.night) return false;
  const [from, to] = settings.night;
  const hour = new Date().getHours();
  return from <= to ? hour >= from && hour < to : hour >= from || hour < to;
}

let snowy = 0;
function drawSnow(noise) {
  if (noise === 0 && snowy === 0) return;
  snowy = noise;
  $('snow').style.opacity = noise * 0.35;
  if (noise === 0) return;
  const ctx = $('snow').getContext('2d');
  const image = ctx.createImageData(86, 56);
  for (let i = 0; i < image.data.length; i += 4) {
    image.data.fill(Math.random() * 200, i, i + 3);
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}

// ---------- Размер окна ----------
function showSize(mini) {
  document.body.classList.toggle('mini', mini);
  if (mini) { openBag(false); openJournal(false); }
  scene.resize(mini ? 'mini' : 'full');
  $('size').title = t(mini ? 'grow' : 'shrink');
  render();
}
$('size').onclick = async () => {
  const mini = !document.body.classList.contains('mini');
  await radio.setMini(mini);
  showSize(mini);
};

// ---------- Запуск ----------
sessions = start.sessions;
$('pin').setAttribute('aria-pressed', String(settings.alwaysOnTop));
scene.change({ worn: new Set(bag.worn), model: settings.model });
await dress(start.wallpaper, false);
drawBag();
showSleep(start.sleep);
showSize(start.mini);
const listen = createListener(radio);
let beat = createBeat(settings.sensitivity);
scene.run((dt) => {
  const session = current();
  const playing = Boolean(session?.playing);
  // На паузе не качаем: в колонках могут быть звуки игры или Discord
  const noise = air.amount();
  const dark = isNight();
  document.body.classList.toggle('night', dark);
  drawSnow(noise);
  // Своё шипение за музыку не считаем
  const moves = beat(playing && noise === 0 ? listen() : null, dt);
  return { noise, dark, signal: air.strange(), playing, progress: progress(session), volume: volumeOf(session) ?? 0, dj: Boolean(playing && session.dj), sleeping: Boolean(session && !playing), ...modesOf(session), ...moves };
});

scene.setVisible(!hidden);
radio.onVisible((on) => { hidden = !on; scene.setVisible(on); });

// Новичку рассказываем, что тут к чему, пока радио не услышит первый трек.
// Начал бить радио: замолкаем, чтобы не перебивать сообщения об ударах
let guiding = true;
function guide() {
  const lines = [t('guide.spin'), t('guide.knob'), t('guide.bag')];
  if (!current()?.playing) lines.unshift(t(mac ? 'guide.musicMac' : 'guide.music'));
  const next = () => {
    if (!guiding || bag.values.bolt > 0 || !lines.length) return;
    notify(lines.shift(), 7500);
    setTimeout(next, 8000);
  };
  next();
}
function showUpdate(version) {
  $('gear').classList.add('fresh');
  $('gear').title = t('newVersion', { version });
  notify(`${t('newVersion', { version })}\n${t('newVersionWhere')}`, 10000);
}
if (start.busyKeys.length) notify(t('keysTaken'));
else if (start.update) showUpdate(start.update);
if (bag.values.bolt === 0) setTimeout(guide, start.busyKeys.length ? 5500 : 1500);
radio.onUpdate(showUpdate);

radio.onCover(({ id, image }) => { covers[id] = image; showCover(); });
radio.onHotkey((action) => {
  if (action === 'louder') changeVolume(0.05);
  else if (action === 'quieter') changeVolume(-0.05);
  else if (current()) radio.command(action, current().id);
});
radio.onSessions((data) => {
  // Заиграл другой источник, а выбранный сейчас замолчит: показываем того, кто звучит
  const started = data.find((s) => s.playing && !sessions.some((old) => old.id === s.id && old.playing));
  if (settings.onlyOne && picked && started && isSpotify(started) !== (picked === 'spotify')) picked = null;
  sessions = data;
  render();
});
radio.onWallpaper((wallpaper) => dress(wallpaper, true));

for (const key of document.querySelectorAll('[data-command]')) {
  key.onclick = () => { const s = current(); if (s) radio.command(key.dataset.command, s.id); };
}
for (const id of ['spotify', 'browser']) {
  $(id).onclick = () => {
    picked = picked === id ? null : id; // второй клик возвращает автопоиск
    if (picked && !current()) radio.open(id);
    render();
  };
}
$('pin').onclick = async () => $('pin').setAttribute('aria-pressed', String(await radio.togglePin()));
$('hide').onclick = () => radio.hide();
$('quit').onclick = () => radio.quit();

const stage = $('stage');
let grabbedAt = null;
let onKnob = false;
let moved = 0; // сколько проехала мышь: чуть-чуть значит тычок
stage.onpointerdown = (event) => {
  stage.setPointerCapture(event.pointerId);
  grabbedAt = { x: event.clientX, y: event.clientY };
  moved = 0;
  onKnob = scene.overKnob(event.clientX, event.clientY);
  if (!onKnob) scene.grab.start();
};
stage.onpointermove = (event) => {
  if (!grabbedAt) {
    stage.classList.toggle('on-knob', scene.overKnob(event.clientX, event.clientY));
    return;
  }
  const [dx, dy] = [event.clientX - grabbedAt.x, event.clientY - grabbedAt.y];
  moved += Math.abs(dx) + Math.abs(dy);
  if (onKnob) changeVolume((dx - dy) / 150); // вверх и вправо громче
  else scene.grab.move(dx, dy);
  grabbedAt = { x: event.clientX, y: event.clientY };
};
// Короткий клик по корпусу это удар. От пятнадцати радио разваливается, ещё семь его чинят
stage.onpointerup = (event) => {
  if (!grabbedAt || onKnob || moved >= 5) return;
  const result = scene.poke(event.clientX, event.clientY);
  if (!result) return;
  guiding = false;
  air.knock(result === 'broken' ? 1 : 0.25);
  if (result === 'warning') notify(t('hit.warning'));
  if (result === 'broken') notify(t('hit.broken'), 8000);
  if (result === 'fixed') notify(t('hit.fixed'));
};
stage.onlostpointercapture = () => { grabbedAt = null; if (!onKnob) scene.grab.end(); };
// Тачпад шлёт много мелких событий, поэтому копим их до одного щелчка колёсика
let rolled = 0;
$('panel').addEventListener('wheel', (event) => {
  rolled += event.deltaY;
  const steps = Math.trunc(rolled / 100);
  rolled -= steps * 100;
  if (steps) changeVolume(-0.05 * steps);
}, { passive: true });
$('rows').addEventListener('wheel', (event) => event.stopPropagation(), { passive: true }); // список листается, а не меняет громкость

// Шкала: клик или протяжка, деления по 5%
const track = $('volume');
const pick = (event) => {
  const { left, width } = track.getBoundingClientRect();
  setVolume(Math.round(((event.clientX - left) / width) * 20) / 20);
};
track.onpointerdown = (event) => { track.setPointerCapture(event.pointerId); pick(event); };
track.onpointermove = (event) => { if (track.hasPointerCapture(event.pointerId)) pick(event); };
track.onkeydown = (event) => {
  const step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[event.key];
  if (step) changeVolume(step);
};
$('mute').onclick = () => {
  const now = volumeOf(current());
  if (now > 0) loudBefore = now;
  setVolume(now > 0 ? 0 : loudBefore);
};

// Пустота над радио пропускает клики насквозь. Пока радио держат мышкой, это выключено
addEventListener('pointerdown', () => radio.hold(true));
for (const type of ['pointerup', 'pointercancel', 'blur']) addEventListener(type, () => radio.hold(false));
