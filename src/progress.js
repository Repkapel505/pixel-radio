// Инвентарь: считает, сколько ты слушаешь, и выдаёт предметы из items.json.
const COUNT_AFTER = 30; // трек засчитан, если звучал хотя бы 30 секунд
const MAX_STEP = 10; // после сна компьютера не приписываем часы

const EMPTY = { tracks: 0, seconds: 0, nightSeconds: 0, wallpapers: [], streak: 0, bestStreak: 0, signals: 0, lastDay: null, unlocked: [], worn: [] };

const dayOf = (date) => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;

// night(): [с какого часа, до какого]; умеет и через полночь, например [22, 6]
function isNight(night, date) {
  if (!Array.isArray(night)) return false;
  const [from, to] = night;
  const hour = date.getHours();
  return from <= to ? hour >= from && hour < to : hour >= from || hour < to;
}

function createProgress(items, saved, night) {
  const data = { ...structuredClone(EMPTY), ...saved };
  let track = null;
  let heard = 0;

  const value = (stat) => (stat === 'wallpapers' ? data.wallpapers.length : data[stat]);

  // Новые предметы сразу надеваются
  function check() {
    const fresh = items.filter((item) => !data.unlocked.includes(item.id) && value(item.stat) >= item.need).map((item) => item.id);
    data.unlocked.push(...fresh);
    data.worn.push(...fresh);
    return fresh;
  }

  return {
    data,
    // Вызывается, пока играет музыка. Возвращает id новых предметов
    listen(trackKey, elapsed, now = new Date()) {
      const step = Math.min(MAX_STEP, Math.max(0, elapsed));
      data.seconds += step;
      if (isNight(night(), now)) data.nightSeconds += step;

      if (trackKey !== track) { track = trackKey; heard = 0; }
      const before = heard;
      heard += step;
      if (before < COUNT_AFTER && heard >= COUNT_AFTER) data.tracks++;

      const today = dayOf(now);
      if (data.lastDay !== today) {
        const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
        data.streak = data.lastDay === dayOf(yesterday) ? data.streak + 1 : 1;
        data.bestStreak = Math.max(data.bestStreak, data.streak);
        data.lastDay = today;
      }
      return check();
    },
    seeWallpaper(title) {
      if (!data.wallpapers.includes(title)) data.wallpapers.push(title);
      return check();
    },
    catchSignal() {
      data.signals++;
      return check();
    },
    toggle(id) {
      if (!data.unlocked.includes(id)) return;
      data.worn = data.worn.includes(id) ? data.worn.filter((x) => x !== id) : [...data.worn, id];
    },
    view: () => ({
      unlocked: data.unlocked,
      worn: data.worn,
      values: Object.fromEntries(items.map((item) => [item.id, value(item.stat)])),
    }),
  };
}

module.exports = { createProgress, isNight };
