// Тексты окна. t('ключ', { имя: значение }) берёт строку из словаря и заполняет {имя}
export const createText = (texts) => (key, values = {}) =>
  (texts[key] ?? key).replace(/\{(\w+)\}/g, (_all, name) => values[name] ?? '');

// Подписывает разметку: data-t — текст, data-t-title — подсказка, data-t-label — подпись для читалок с экрана
export function translatePage(t, language) {
  document.documentElement.lang = language;
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll('[data-t-title]')) el.title = t(el.dataset.tTitle);
  for (const el of document.querySelectorAll('[data-t-label]')) el.setAttribute('aria-label', t(el.dataset.tLabel));
}
