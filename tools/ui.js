// Складывает окно в build/ui: своё из ui, чужое (Three.js и шрифт) из node_modules. Запускает Tauri перед сборкой.
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'build', 'ui');
const vendor = path.join(out, 'vendor');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'ui'), out, { recursive: true });
fs.mkdirSync(vendor);
const take = (from, name = path.basename(from)) => fs.copyFileSync(path.join(root, 'node_modules', from), path.join(vendor, name));
take('three/build/three.module.js');
take('three/build/three.core.js');
take('three/LICENSE', 'three.LICENSE.txt');
take('@fontsource/tiny5/LICENSE', 'tiny5.LICENSE.txt');
for (const part of ['cyrillic', 'latin', 'latin-ext']) take(`@fontsource/tiny5/files/tiny5-${part}-400-normal.woff2`);
