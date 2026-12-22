// Настройки: значения по умолчанию и проверка всего, что пришло из файла или окна настроек.
const MODELS = ['auto', 'boombox', 'tube', 'walkie'];
const HOTKEYS = {
  toggle: 'Control+Alt+P',
  next: 'Control+Alt+.',
  prev: 'Control+Alt+,',
  louder: 'Control+Alt+=',
  quieter: 'Control+Alt+-',
  show: 'Control+Alt+R',
};
const DEFAULTS = {
  language: 'auto', // auto: как в системе, ru, en
  model: 'auto',
  sensitivity: 1.5, // отклик на музыку, 0.3 … 4
  noteEverySeconds: [1.5, 5], // пауза между нотами, от и до
  hiss: 0.02, // громкость шипения при смене трека, 0 … 0.1
  calm: false, // без помех и красного сигнала
  night: [0, 6], // часы ночного режима или null
  signalOnceIn: 100, // редкое событие: раз в столько треков, 0 выключает
  onlyOne: true, // новый источник ставит прежний на паузу
  alwaysOnTop: true,
  wallpaperSource: 'auto', // auto: Wallpaper Engine, если запущен; system: всегда обои системы
  wallpaperEnginePath: null, // null: найти самим
  hotkeys: HOTKEYS,
};

const number = (value, min, max, fallback) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);
const hour = (value) => Number.isInteger(value) && value >= 0 && value <= 23;

function clean(input) {
  const s = input && typeof input === 'object' ? input : {};
  const [from, to] = Array.isArray(s.noteEverySeconds) ? s.noteEverySeconds : [];
  const min = number(from, 0.2, 120, DEFAULTS.noteEverySeconds[0]);
  const night = Array.isArray(s.night) && s.night.length === 2 && s.night.every(hour) && s.night[0] !== s.night[1] ? [...s.night] : [...DEFAULTS.night];
  return {
    language: ['ru', 'en'].includes(s.language) ? s.language : DEFAULTS.language,
    model: MODELS.includes(s.model) ? s.model : DEFAULTS.model,
    sensitivity: number(s.sensitivity, 0.3, 4, DEFAULTS.sensitivity),
    noteEverySeconds: [min, Math.max(min, number(to, 0.2, 120, DEFAULTS.noteEverySeconds[1]))],
    hiss: number(s.hiss, 0, 0.1, DEFAULTS.hiss),
    calm: s.calm === true,
    night: s.night === null ? null : night,
    signalOnceIn: Math.round(number(s.signalOnceIn, 0, 100000, DEFAULTS.signalOnceIn)),
    onlyOne: s.onlyOne !== false,
    alwaysOnTop: s.alwaysOnTop !== false,
    wallpaperSource: s.wallpaperSource === 'system' ? 'system' : 'auto',
    wallpaperEnginePath: typeof s.wallpaperEnginePath === 'string' && s.wallpaperEnginePath ? s.wallpaperEnginePath : null,
    hotkeys: Object.fromEntries(Object.entries(HOTKEYS).map(([action, keys]) =>
      [action, typeof s.hotkeys?.[action] === 'string' ? s.hotkeys[action] : keys])),
  };
}

module.exports = { MODELS, clean };
