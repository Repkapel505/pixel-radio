import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createText } from '../src/ui/text.js';

const require = createRequire(import.meta.url);
const { LANGUAGES, pickLanguage } = require('../src/lang.js');
const items = require('../src/items.json');
const { MODELS } = require('../src/settings.js');
const { ru, en } = LANGUAGES;
const read = (name) => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');

test('в словарях одни и те же ключи и подстановки', () => {
  assert.deepEqual(Object.keys(en), Object.keys(ru));
  const holes = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
  for (const key of Object.keys(ru)) {
    assert.deepEqual(holes(en[key]), holes(ru[key]), key);
    assert.equal(en[key] === '', ru[key] === '', key);
    assert.doesNotMatch(en[key], /[А-Яа-яЁё]/, key);
  }
});
test('всё, что просит программа, есть в словаре', () => {
  const asked = [];
  for (const name of ['main.js', 'ui/app.js', 'ui/settings.js']) asked.push(...[...read(name).matchAll(/\bt\('([^']+)'/g)].map((m) => m[1]));
  for (const name of ['ui/index.html', 'ui/settings.html']) {
    const html = read(name);
    asked.push(...[...html.matchAll(/data-t(?:-title|-label)?="([^"]+)"/g)].map((m) => m[1]));
    assert.doesNotMatch(html.replace('>Русский<', ''), /[А-Яа-яЁё]/, name);
  }
  asked.push('grow', 'shrink', ...MODELS.map((id) => `model.${id}`), ...items.flatMap(({ id }) => ['name', 'text', 'goal'].map((part) => `item.${id}.${part}`)));
  for (const key of asked) assert.ok(key in ru, `нет ключа ${key}`);
  assert.ok(asked.length > 90);
});
test('язык: выбор важнее системы, чужой язык получает английский', () => {
  assert.equal(pickLanguage('en', ['ru-RU']), 'en');
  assert.equal(pickLanguage('auto', ['ru-RU', 'en-US']), 'ru');
  assert.equal(pickLanguage('auto', ['pl-PL', 'ru-RU']), 'en');
  assert.equal(pickLanguage('auto', []), 'en');
});
test('подстановка значений', () => {
  const t = createText(en);
  assert.equal(t('sleepSet', { minutes: 15 }), 'The radio will sleep in 15 minutes. Click again for longer.');
  assert.equal(t('нет такого'), 'нет такого');
});
