// Окно настроек: показывает текущие значения и сразу отправляет каждое изменение.
import { loadImage, makePalette } from './palette.js';
import { createText, translatePage } from './text.js';

const $ = (id) => document.getElementById(id);
const { radio } = window;
const ACTIONS = ['toggle', 'next', 'prev', 'louder', 'quieter', 'show'];
const SYMBOLS = { Equal: '=', Minus: '-', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Backquote: '`' };

let view = await radio.settings();
const t = createText(view.texts);
translatePage(t, view.language);
document.title = t('settingsTitle');
const mac = view.platform === 'darwin';
document.body.classList.toggle('mac', mac);
if (mac) {
  document.querySelector('label:has(#onlyOne) small').textContent = t('onlyOneHintMac');
  $('hotkeysHint').textContent = t('hotkeysHintMac');
}
// Клавиши зовём так, как они подписаны на клавиатуре. Значков ⌃⌥ нет в пиксельном шрифте, и знают их не все
const NAMES = mac ? { Alt: 'Option', Super: 'Command' } : { Control: 'Ctrl', Super: 'Win' };
const pretty = (keys) => keys.split('+').map((key) => NAMES[key] ?? key).join(' + ') || t('off');

async function change(patch) {
  view = await radio.changeSettings(patch);
  draw();
}

// Из нажатия собирает запись вроде Control+Alt+P. По event.code, чтобы раскладка не мешала
function readKeys(event) {
  const { code } = event;
  const key = /^Key[A-Z]$/.test(code) ? code.slice(3)
    : /^Digit\d$/.test(code) ? code.slice(5)
      : /^F\d{1,2}$|^Space$|^Home$|^End$|^PageUp$|^PageDown$|^Insert$|^Delete$/.test(code) ? code
        : code.startsWith('Arrow') ? code.slice(5)
          : SYMBOLS[code];
  const held = [event.ctrlKey && 'Control', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Super'].filter(Boolean);
  // Одна буква без Ctrl или Alt отобрала бы её у всех программ
  if (!key || (!/^F\d/.test(key) && !event.ctrlKey && !event.altKey && !event.metaKey)) return null;
  return [...held, key].join('+');
}

function draw() {
  const { settings: s } = view;
  $('language').value = s.language;
  $('model').value = s.model;
  $('wallpaperSource').value = s.wallpaperSource;
  $('engine').hidden = mac || s.wallpaperSource !== 'auto';
  $('folder').textContent = view.engineFolder ? `\u2066${view.engineFolder}\u2069` : t('engineMissing');
  $('folder').title = view.engineFolder ?? '';
  $('alwaysOnTop').checked = s.alwaysOnTop;
  $('gamesLine').hidden = mac; // там полный экран и так живёт отдельно
  $('hideInGames').checked = s.hideInGames;
  $('checkUpdates').checked = s.checkUpdates;
  $('version').textContent = `PS1 Style Radio ${view.version}`;
  $('update').hidden = !view.update;
  $('updateText').textContent = t('newVersion', { version: view.update });
  $('loginLine').hidden = !view.packaged;
  $('login').checked = view.login;
  $('sensitivity').value = s.sensitivity;
  $('sensitivity').previousElementSibling.textContent = `×${s.sensitivity}`;
  const notes = JSON.stringify(s.noteEverySeconds);
  if (![...$('notes').options].some((option) => option.value === notes)) $('notes').add(new Option(t('notesCustom', { from: s.noteEverySeconds[0], to: s.noteEverySeconds[1] }), notes));
  $('notes').value = notes;
  $('onlyOne').checked = s.onlyOne;
  $('calm').checked = s.calm;
  $('hiss').value = s.hiss;
  $('hiss').disabled = $('signals').disabled = s.calm;
  $('hiss').previousElementSibling.textContent = s.hiss ? `${Math.round(s.hiss * 1000)}%` : t('off');
  $('signals').checked = s.signalOnceIn > 0 && !s.calm;
  $('nightOn').checked = Boolean(s.night);
  $('nightLine').hidden = !s.night;
  if (s.night) [$('nightFrom').value, $('nightTo').value] = s.night;
  for (const action of ACTIONS) {
    const field = $(`key-${action}`);
    const keys = s.hotkeys[action];
    const busy = view.busyKeys.includes(keys);
    field.value = pretty(keys);
    field.classList.toggle('busy', busy);
    field.title = busy ? t('keyTaken') : field.value; // длинное сочетание в поле не влезает
  }
}

for (const id of view.models) $('model').add(new Option(t(`model.${id}`), id));
for (const action of ACTIONS) {
  const line = document.createElement('label');
  const field = document.createElement('input');
  field.id = `key-${action}`;
  field.readOnly = true;
  line.append(t(`key.${action}`), field);
  $('hotkeys').append(line);
  // Пока ждём нажатие, старые сочетания молчат, иначе их перехватит само радио
  field.onfocus = () => { radio.pauseHotkeys(true); field.value = t('pressKeys'); };
  field.onblur = () => { radio.pauseHotkeys(false).then((next) => { view = next; draw(); }); };
  field.onkeydown = (event) => {
    if (event.key === 'Tab') return;
    event.preventDefault();
    const keys = event.key === 'Backspace' ? '' : event.key === 'Escape' ? view.settings.hotkeys[action] : readKeys(event);
    if (keys === null) return;
    const hotkeys = { ...view.settings.hotkeys };
    // Одно сочетание на одно действие: у прежнего хозяина отбираем
    for (const other of Object.keys(hotkeys)) if (keys && hotkeys[other] === keys) hotkeys[other] = '';
    hotkeys[action] = keys;
    change({ hotkeys }).then(() => field.blur());
  };
}

for (const id of ['language', 'model', 'wallpaperSource']) $(id).onchange = () => change({ [id]: $(id).value });
for (const id of ['alwaysOnTop', 'hideInGames', 'checkUpdates', 'calm', 'onlyOne']) $(id).onchange = () => change({ [id]: $(id).checked });
for (const id of ['sensitivity', 'hiss']) $(id).oninput = () => change({ [id]: Number($(id).value) });
$('notes').onchange = () => change({ noteEverySeconds: JSON.parse($('notes').value) });
$('signals').onchange = () => change({ signalOnceIn: $('signals').checked ? 100 : 0 });
$('nightOn').onchange = () => change({ night: $('nightOn').checked ? [0, 6] : null });
for (const id of ['nightFrom', 'nightTo']) $(id).onchange = () => change({ night: [$('nightFrom').valueAsNumber, $('nightTo').valueAsNumber] });
$('login').onchange = () => change({ login: $('login').checked });
$('pick').onclick = async () => { view = await radio.pickFolder(); draw(); };
$('download').onclick = () => radio.open('update');
$('form').onsubmit = (event) => event.preventDefault();

async function dress(wallpaper) {
  const palette = makePalette(wallpaper ? await loadImage(wallpaper.image) : new OffscreenCanvas(1, 1));
  for (const [name, value] of Object.entries(palette.css)) document.documentElement.style.setProperty(name, value);
}
radio.onWallpaper(dress);
radio.onUpdate(async () => { view = await radio.settings(); draw(); });
radio.onSettings(async () => { view = await radio.settings(); draw(); }); // булавку могли нажать на самом радио
if (mac) $('wallpaperSource').parentElement.hidden = true;
await dress(view.wallpaper);
draw();
