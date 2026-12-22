// Дневник эфира: что играло и что играло чаще всего.
const WEEK_MS = 7 * 24 * 3600 * 1000;
const KEEP = 2000; // больше записей не храним

function createJournal(saved) {
  const entries = Array.isArray(saved) ? saved : [];
  return {
    entries,
    add({ title, artist }, now = Date.now()) {
      if (!title) return;
      entries.push({ at: now, title, artist });
      if (entries.length > KEEP) entries.splice(0, entries.length - KEEP);
    },
    view(now = Date.now()) {
      const counts = new Map();
      for (const { at, title, artist } of entries) {
        if (now - at > WEEK_MS) continue;
        const key = `${title}|${artist}`;
        const row = counts.get(key) ?? { title, artist, count: 0 };
        row.count++;
        counts.set(key, row);
      }
      return {
        recent: entries.slice(-20).reverse(),
        top: [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 10),
      };
    },
  };
}

module.exports = { createJournal };
