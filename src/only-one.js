// Один источник за раз: кто заиграл последним, тот и звучит, остальных ставим на паузу.
// pause(id) просит источник замолчать
function createOnlyOne(pause) {
  let before = new Set(); // кто звучал в прошлый раз

  // Команду шлём только в момент старта: плеер останавливается не сразу, и повторы ему ни к чему
  return function check(sessions, enabled) {
    const now = new Set(enabled ? sessions.filter((s) => s.playing).map((s) => s.id) : []);
    const started = [...now].filter((id) => !before.has(id));
    before = now;
    if (!started.length) return;
    // Если звучали уже при запуске радио, оставляем первого: его же радио и показывает
    for (const id of now) if (id !== started[0]) pause(id);
  };
}

module.exports = { createOnlyOne };
