// Рисует иконки в src-tauri/icons из пиксельной карты: npm run icon
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const COLORS = { D: '10191b', B: '4f8088', A: '7fe0ee', M: 'c3cdcc', W: 'ffffff' };
const MAP = [
  '..............A.',
  '..............M.',
  '...MMMMMMMMM.M..',
  '...M.......MM...',
  'DDDDDDDDDDDDDDDD',
  'DBBBBBBBBBBBBBBD',
  'DBAAAWAAAABMBMBD',
  'DBAAAWAAAABBBBBD',
  'DBBBBBBBBBBBBBBD',
  'DBMMMBBBBBBMMMBD',
  'DMDDDMDDDDMDDDMD',
  'DMDADMDWWDMDADMD',
  'DMDDDMDDDDMDDDMD',
  'DBMMMBBBBBBMMMBD',
  'DDDDDDDDDDDDDDDD',
  '................',
];
const SIZES = [16, 32, 48, 64, 256]; // Windows сам берёт нужный: 16 у часов, крупные на рабочем столе

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return out;
}

function png(size) {
  const scale = size / 16;
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) {
      const color = COLORS[MAP[Math.floor(y / scale)][Math.floor(x / scale)]];
      if (color) row.write(`${color}ff`, 1 + x * 4, 'hex');
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6], 8); // 8 бит на канал, RGBA
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

if (MAP.length !== 16 || MAP.some((row) => row.length !== 16)) throw new Error('Карта должна быть 16×16');
const images = SIZES.map(png);
const head = Buffer.alloc(6 + 16 * SIZES.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(SIZES.length, 4);
let offset = head.length;
SIZES.forEach((size, i) => {
  const at = 6 + i * 16;
  head.set([size % 256, size % 256], at); // 256 записывается как 0
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(images[i].length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += images[i].length;
});
const save = (name, data) => fs.writeFileSync(path.join(__dirname, '..', 'src-tauri', 'icons', name), data);
save('icon.ico', Buffer.concat([head, ...images]));
// Для мака: иконка программы и значок у часов в двух размерах
save('icon.png', png(1024));
save('tray.png', png(16));
save('tray@2x.png', png(32));
// Маку нужен свой формат .icns: подпись, общая длина и подряд картинки, каждая со своим кодом размера
const ICNS = { ic11: 32, ic12: 64, ic07: 128, ic08: 256, ic09: 512, ic10: 1024 };
const block = (type, data) => {
  const head = Buffer.alloc(8);
  head.write(type, 0, 'latin1');
  head.writeUInt32BE(data.length + 8, 4);
  return Buffer.concat([head, data]);
};
save('icon.icns', block('icns', Buffer.concat(Object.entries(ICNS).map(([type, size]) => block(type, png(size))))));
