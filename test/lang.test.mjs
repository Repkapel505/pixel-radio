import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createText } from '../ui/text.js';

const read = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const [ru, en, items] = ['ru', 'en', 'items'].map((name) => JSON.parse(read(`data/${name}.json`)));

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
  for (const name of ['ui/app.js', 'ui/settings.js']) asked.push(...[...read(name).matchAll(/\bt\('([^']+)'/g)].map((m) => m[1]));
  for (const name of ['app', 'commands', 'tray', 'windows_ui']) asked.push(...[...read(`src-tauri/src/${name}.rs`).matchAll(/\btext\(&?app, "([^"]+)"/g)].map((m) => m[1]));
  for (const name of ['ui/index.html', 'ui/settings.html']) {
    const html = read(name);
    asked.push(...[...html.matchAll(/data-t(?:-title|-label)?="([^"]+)"/g)].map((m) => m[1]));
    assert.doesNotMatch(html.replace('>Русский<', ''), /[А-Яа-яЁё]/, name);
  }
  const models = [.../MODELS: [^=]+= \[([^\]]+)/.exec(read('src-tauri/src/settings.rs'))[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  assert.equal(models.length, 6);
  asked.push('grow', 'shrink', ...models.map((id) => `model.${id}`), ...items.flatMap(({ id }) => ['name', 'text', 'goal'].map((part) => `item.${id}.${part}`)));
  for (const key of asked) assert.ok(key in ru, `нет ключа ${key}`);
  assert.ok(asked.length > 90);
});
test('окно просит только те команды и события, которые есть в программе', () => {
  const bridge = read('ui/bridge.js');
  const known = /generate_handler!\[([^\]]+)/.exec(read('src-tauri/src/commands.rs'))[1].split(',').map((name) => name.trim());
  const asked = [...bridge.matchAll(/invoke\('(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(asked)].sort(), [...known].sort());
  const rust = ['app', 'hotkeys', 'updates', 'windows_ui'].map((name) => read(`src-tauri/src/${name}.rs`)).join('');
  for (const event of /EVENTS = \[([^\]]+)/.exec(bridge)[1].matchAll(/'(\w+)'/g)) assert.match(rust, new RegExp(`emit(_to)?\\((?:"main", )?"${event[1]}"`));
  const used = ['app', 'settings'].flatMap((name) => [...read(`ui/${name}.js`).matchAll(/\bradio\.(\w+)/g)].map((m) => m[1]));
  for (const name of used) assert.match(bridge, new RegExp(`\\b${name}:`), name);
});
test('подстановка значений', () => {
  const t = createText(en);
  assert.equal(t('sleepSet', { minutes: 15 }), 'The radio will sleep in 15 minutes. Click again for longer.');
  assert.equal(t('нет такого'), 'нет такого');
});
