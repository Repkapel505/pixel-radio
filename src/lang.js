// Язык: выбирает словарь из src/lang и подставляет значения в текст.
const LANGUAGES = { ru: require('./lang/ru.json'), en: require('./lang/en.json') };

// chosen: 'auto', 'ru' или 'en'. system: список языков системы, например ['pl-PL', 'en-US']
function pickLanguage(chosen, system) {
  if (Object.hasOwn(LANGUAGES, chosen)) return chosen;
  return /^ru\b/i.test(system[0] ?? '') ? 'ru' : 'en';
}

module.exports = { LANGUAGES, pickLanguage };
