// Громкость баса, середины и верхов из колонок. Слушает и считает программа (src-tauri/src/audio.rs), сюда приходят готовые числа.
const STALE_MS = 400;

export function createListener(radio) {
  let levels = null;
  let at = 0;
  radio.onLevels((next) => {
    levels = next && { bass: next[0], mid: next[1], high: next[2] };
    at = performance.now();
  });
  // null, если звук недоступен или вестей давно не было
  return () => (performance.now() - at < STALE_MS ? levels : null);
}
