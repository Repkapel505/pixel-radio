// Таймер сна: в последнюю минуту плавно убирает звук, ставит паузу и возвращает прежнюю громкость.
const FADE_MS = 60_000;
const RESTORE_MS = 2000; // пауза срабатывает не мгновенно, поэтому громкость возвращаем чуть позже

// player: { playing(): сессия или null, volume(level, id), pause(id) }
function createSleep(player, now = Date.now) {
  let until = null;
  let fading = null; // { id, from } пока звук затихает
  let restoring = null; // { id, level, at } после паузы

  function restore(target) {
    if (target) player.volume(target.level ?? target.from, target.id);
  }

  return {
    set(minutes) {
      restore(fading);
      fading = null;
      until = minutes > 0 ? now() + minutes * 60_000 : null;
    },
    // Громкость тронули руками: значит, ещё не спят
    touched() {
      if (!fading) return false;
      fading = null;
      until = null;
      return true;
    },
    // Программу закрывают посреди затухания: не оставлять плеер тихим
    stop() {
      restore(fading ?? restoring);
      fading = restoring = until = null;
    },
    minutesLeft: () => (until === null ? 0 : Math.max(1, Math.ceil((until - now()) / 60_000))),
    tick() {
      if (restoring && now() >= restoring.at) {
        restore(restoring);
        restoring = null;
      }
      if (until === null) return;
      const left = until - now();
      if (left <= 0) {
        const session = player.playing();
        const id = fading?.id ?? session?.id;
        if (id) player.pause(id);
        if (fading) restoring = { id: fading.id, level: fading.from, at: now() + RESTORE_MS };
        fading = null;
        until = null;
        return;
      }
      if (left > FADE_MS) return;
      if (!fading) {
        const session = player.playing();
        if (!session || !(session.volume > 0)) return;
        fading = { id: session.id, from: session.volume };
      }
      player.volume(fading.from * (left / FADE_MS), fading.id);
    },
  };
}

module.exports = { createSleep };
