// Радио и ноты: low-poly сцена с «болячками» PlayStation 1.
import * as THREE from './vendor/three.module.js';
import { drawSticker } from './icons.js';
import { createModels } from './models.js';
import { createDamage, drawCrack } from './damage.js';

// Два размера окна (те же числа в SIZES, main.js) и место камеры для каждого
const VIEWS = {
  full: { width: 360, height: 544, z: 11.1, y: -0.13 },
  mini: { width: 208, height: 268, z: 9.6, y: 0.36 },
};
const PIXEL = 2; // один пиксель сцены = 2×2 на экране
const FPS = 30;
const CALM_FPS = 15; // на паузе радио лишь медленно покачивается, чаще рисовать незачем
const RED = new THREE.Color(1, 0.12, 0.08);
const STARE = 10; // секунд смотреть радио в спину, чтобы оно это заметило
const REST = { x: 0.16, y: -0.35 };

// ---------- Эффекты PS1 ----------
// 1) вершины прыгают по сетке пикселей: у приставки не было дробных координат
// 2) текстуры «плывут»: она не учитывала перспективу
// 3) 15-битный цвет с точечным рисунком (dithering)
const grid = { value: new THREE.Vector2(1, 1) }; // общая сетка: меняется вместе с размером окна
function ps1(material) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grid = grid;
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying float vW;\nuniform vec2 grid;\nvoid main() {')
      .replace('#include <project_vertex>', `#include <project_vertex>
        gl_Position.xy = floor(gl_Position.xy / gl_Position.w * grid + 0.5) / grid * gl_Position.w;
        vW = gl_Position.w;
        #ifdef USE_MAP
          vMapUv *= vW;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `varying float vW;
        float bayer2(vec2 p) { p = floor(p); return fract(p.x / 2.0 + p.y * p.y * 0.75); }
        float bayer4(vec2 p) { return bayer2(p * 0.5) * 0.25 + bayer2(p); }
        // Пиксель экрана показывает среднее по всему кусочку рисунка под ним, 4 на 4 точки.
        // С одной точкой при вращении выпадали то одни детали, то другие, и всё мерцало
        vec4 calmTexel(sampler2D image, vec2 uv) {
          vec2 dx = dFdx(uv), dy = dFdy(uv);
          vec4 sum = vec4(0.0);
          for (int i = 0; i < 16; i++) {
            vec2 at = (vec2(float(i % 4), float(i / 4)) - 1.5) / 4.0;
            vec4 texel = textureLod(image, uv + dx * at.x + dy * at.y, 0.0);
            sum += vec4(texel.rgb * texel.a, texel.a);
          }
          return vec4(sum.rgb / max(sum.a, 0.001), sum.a / 16.0);
        }
        void main() {`)
      .replace('#include <map_fragment>', `#ifdef USE_MAP
          diffuseColor *= calmTexel(map, vMapUv / vW);
        #endif`)
      .replace('#include <dithering_fragment>',
        'gl_FragColor.rgb = floor(gl_FragColor.rgb * 31.0 + bayer4(gl_FragCoord.xy)) / 31.0;');
  };
  return material;
}

const lit = (options = {}) => ps1(new THREE.MeshLambertMaterial({ flatShading: true, ...options }));
const glow = (options = {}) => ps1(new THREE.MeshBasicMaterial(options));

function makeTexture(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  return { texture, ctx: canvas.getContext('2d'), width, height };
}

// Случайность с зерном: царапины на одних и тех же местах при каждой перекраске
function seeded(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

// onAct(что): радио крутили, разглядывали со спины или сменили ему корпус. За это дают предметы
export function createScene(canvas, getNotePause, items, onAct, isCalm) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false });
  renderer.setPixelRatio(1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 40);
  let view;
  function aim({ width, height, y, z }) {
    renderer.setSize(width, height, false);
    grid.value.set(width / 2, height / 2);
    camera.aspect = width / height;
    camera.position.set(0, y, z);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  function resize(name) {
    view = VIEWS[name];
    aim({ ...view, width: view.width / PIXEL, height: view.height / PIXEL });
  }
  resize('full');
  const ambient = new THREE.AmbientLight(0xffffff, 1.1);
  const key = new THREE.DirectionalLight(0xffffff, 3);
  key.position.set(-3, 4, 6);
  const rim = new THREE.DirectionalLight(0xffffff, 2.2);
  rim.position.set(5, 1, -2);
  const lamp = new THREE.PointLight(0xffffff, 0, 6); // ночью светит от шкалы
  lamp.position.set(-0.4, 0.75, 1.5);
  scene.add(ambient, key, rim, lamp);

  // ---------- Модель ----------
  const tex = {
    shell: makeTexture(64, 64),
    front: makeTexture(128, 72),
    back: makeTexture(128, 72),
    cone: makeTexture(48, 48),
    dial: makeTexture(96, 14),
    tape: makeTexture(48, 32),
    bolt: makeTexture(11, 11),
    skull: makeTexture(11, 11),
  };
  const mat = {
    shell: lit({ map: tex.shell.texture }),
    front: lit({ map: tex.front.texture }),
    back: lit({ map: tex.back.texture }),
    cone: lit({ map: tex.cone.texture }),
    dial: glow({ map: tex.dial.texture }),
    tape: glow({ map: tex.tape.texture }),
    bolt: lit({ map: tex.bolt.texture, alphaTest: 0.5 }),
    skull: lit({ map: tex.skull.texture, alphaTest: 0.5 }),
    ring: lit(),
    knob: lit(),
    tip: glow(),
    metal: lit(),
    dark: lit(),
    accent: lit(),
    needle: glow(),
    note: lit(),
    // Цвета вещей от обоев не зависят
    paper: lit({ color: '#f4f4ec' }),
    plaster: lit({ color: '#e0a878' }),
    red: lit({ color: '#d8341f' }),
    black: lit({ color: '#101416' }),
    brass: lit({ color: '#e0b040' }),
    vinyl: lit({ color: '#1b2023' }),
    tapeBrown: lit({ color: '#6b3f22' }),
    smoke: lit({ color: '#8b9294' }),
  };
  // Вершины прыгают по пикселям, и под углом тонкая деталь проваливалась за ту, на которой лежит.
  // Поэтому то, что лежит выше, в споре за пиксель получает фору. Она растёт с наклоном, как и сама ошибка
  const layers = { dark: 0.7, plaster: 1, cone: 2, dial: 2, bolt: 2, skull: 2, paper: 2, tape: 3, needle: 3, black: 3 };
  for (const [name, layer] of Object.entries(layers)) Object.assign(mat[name], { polygonOffset: true, polygonOffsetFactor: -layer });
  const rainbow = ['#e0452f', '#ff9a3c', '#ffd84a', '#7ddc5a', '#6fd6e8', '#c07bf0'].map((color) => lit({ color }));

  const radio = new THREE.Group();
  radio.position.y = 0.0;
  radio.scale.setScalar(0.94);
  scene.add(radio);

  const add = (geometry, material, x, y, z, parent = radio) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

  for (const id of ['bolt', 'skull']) drawSticker(tex[id].ctx, items.find((item) => item.id === id).icon);
  const models = createModels(mat, radio);
  let model = models.boombox;
  let modelName = 'boombox';
  const damage = createDamage();
  const cracksOn = (on) => { for (const crack of damage.of(modelName).cracks) if (crack.on === on) drawCrack(tex[on].ctx, crack, seeded(crack.seed), on === 'tape' ? 0.8 : 1); };

  // ---------- Раскраска под обои ----------
  function grime({ ctx, width, height }, palette, seed) {
    const random = seeded(seed);
    for (let i = 0; i < width * height * 0.3; i++) {
      ctx.fillStyle = random() < 0.5 ? 'rgb(255 255 255 / .05)' : 'rgb(0 0 0 / .1)';
      ctx.fillRect(Math.floor(random() * width), Math.floor(random() * height), 1, 1);
    }
    // Потёртости собираются у краёв, там корпус чаще хватают
    for (let i = 0; i < 70 * palette.wear; i++) {
      const edge = Math.floor(random() ** 3 * 7);
      const vertical = random() < 0.35;
      const x = vertical ? (random() < 0.5 ? edge : width - 1 - edge) : Math.floor(random() * width);
      const y = vertical ? Math.floor(random() * height) : random() < 0.5 ? edge : height - 1 - edge;
      ctx.fillStyle = random() < 0.4 ? palette.metal : palette.bodyDark;
      ctx.fillRect(x, y, vertical ? 1 : 1 + Math.floor(random() * 4), vertical ? 1 + Math.floor(random() * 4) : 1);
    }
  }

  function fill({ ctx, width, height }, color) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, width, height);
  }

  // Что сейчас на радио: цвета, обои, обложка и надетые предметы
  const look = { palette: null, image: null, cover: null, worn: new Set(), model: 'auto' };
  function change(part) {
    Object.assign(look, part);
    if (look.palette) paint();
  }

  function pickModel() {
    const name = models[look.model] ? look.model : look.palette.mood;
    model = models[name];
    modelName = name;
    for (const other of Object.values(models)) other.group.visible = other === model;
    return name;
  }

  // Свой материал у каждого корпуса: у приёмника волокна дерева, у рации ржавчина
  function patina({ ctx, width, height }, name, palette, seed) {
    const random = seeded(seed);
    if (name === 'tube' || name === 'tv') {
      ctx.fillStyle = palette.bodyDark;
      for (let y = 0; y < height; y += 2) {
        ctx.globalAlpha = 0.1 + random() * 0.35;
        ctx.fillRect(0, y, width, 1);
        ctx.fillRect(Math.floor(random() * width), y + 1, Math.floor(random() * 30), 1);
      }
      ctx.globalAlpha = 1;
    }
    if (name === 'walkie') {
      for (let i = 0; i < 9; i++) {
        const [x, y, r] = [random() * width, random() * height, 2 + random() * 6];
        for (let dot = 0; dot < r * r * 2; dot++) {
          const [angle, far] = [random() * Math.PI * 2, random() * r];
          ctx.fillStyle = random() < 0.5 ? '#7a3f1f' : '#54290f';
          ctx.fillRect(Math.floor(x + Math.cos(angle) * far), Math.floor(y + Math.sin(angle) * far), 1, 1);
        }
      }
    }
  }

  // Пятна поверх краски, у каждой стенки свои
  function camouflage({ ctx, width, height }, seed) {
    const random = seeded(seed);
    for (const color of ['#5d7a3a', '#39492a', '#6b5434', '#5d7a3a']) {
      ctx.fillStyle = color;
      for (let i = 0; i < width * height / 700; i++) {
        let [x, y] = [random() * width, random() * height];
        for (let part = 0; part < 7; part++) {
          ctx.fillRect(Math.floor(x), Math.floor(y), 4 + Math.floor(random() * 9), 3 + Math.floor(random() * 5));
          x += random() * 10 - 5;
          y += random() * 6 - 3;
        }
      }
    }
  }

  function paint() {
    const { worn } = look;
    const name = pickModel();
    onAct(`model:${name}`);
    const palette = worn.has('gold') ? { ...look.palette, body: '#d39b2a', bodyDark: '#4a3210' } : look.palette;
    fill(tex.shell, palette.body);
    patina(tex.shell, name, palette, 5);
    if (worn.has('camo')) camouflage(tex.shell, 3);
    grime(tex.shell, palette, 11);

    fill(tex.front, palette.body);
    patina(tex.front, name, palette, 7);
    if (worn.has('camo')) camouflage(tex.front, 13);
    let { ctx } = tex.front;
    ctx.fillStyle = palette.bodyDark;
    ctx.fillRect(0, 21, 128, 1);
    ctx.fillStyle = palette.accent;
    ctx.fillRect(0, 23, 128, 2);
    if (worn.has('checker')) {
      for (let x = 0; x < 128; x += 3) {
        for (const row of [0, 1]) {
          ctx.fillStyle = (x / 3 + row) % 2 ? '#f4f4ec' : '#1a2022';
          ctx.fillRect(x, 21 + row * 3, 3, 3);
        }
      }
    }
    if (worn.has('flames')) {
      for (let x = 0; x < 128; x++) {
        const tongue = 5 + 15 * (1 - (x % 16) / 16) ** 1.6 * (x % 32 < 16 ? 1 : 0.65);
        for (const [color, part] of [['#d8341f', 1], ['#ff8a2a', 0.65], ['#ffd84a', 0.35]]) {
          ctx.fillStyle = color;
          ctx.fillRect(x, 72 - Math.round(tongue * part), 1, 20);
        }
      }
    }
    grime(tex.front, palette, 23);
    cracksOn('front');

    // Задняя стенка: решётка, отсек батареек, шильдик
    fill(tex.back, palette.body);
    patina(tex.back, name, palette, 9);
    if (worn.has('camo')) camouflage(tex.back, 17);
    ({ ctx } = tex.back);
    ctx.fillStyle = palette.bodyDark;
    for (let y = 10; y < 28; y += 4) ctx.fillRect(14, y, 100, 2);
    ctx.strokeStyle = palette.bodyDark;
    ctx.strokeRect(24.5, 38.5, 79, 24);
    ctx.fillStyle = palette.metal;
    for (const [x, y] of [[4, 4], [122, 4], [4, 66], [122, 66]]) ctx.fillRect(x, y, 2, 2);
    ctx.fillStyle = palette.ink;
    ctx.font = "10px 'Tiny5'";
    ctx.textAlign = 'center';
    ctx.fillText('repkapel.dev', 64, 54);
    grime(tex.back, palette, 37);
    cracksOn('back');

    fill(tex.cone, palette.bodyDark);
    ({ ctx } = tex.cone);
    ctx.fillStyle = palette.metal;
    // Дырочки 2 на 2: одиночные точки размером с пиксель экрана рябят при вращении
    ctx.globalAlpha = 0.55;
    for (let y = 1; y < 48; y += 4) for (let x = y % 8 === 1 ? 1 : 3; x < 48; x += 4) ctx.fillRect(x, y, 2, 2);
    ctx.globalAlpha = 1;
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.arc(24, 24, 7, 0, Math.PI * 2);
    ctx.fill();
    if (worn.has('eye')) {
      for (const [color, w, h] of [['#f4f4ec', 26, 14], ['#d8341f', 12, 12], ['#1a2022', 4, 10]]) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(24, 24, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawDial(palette);
    drawTape();
    for (const { texture } of Object.values(tex)) texture.needsUpdate = true;
    mat.metal.color.set(palette.metal);
    mat.dark.color.set(palette.bodyDark);
    mat.accent.color.set(palette.accent);
    mat.note.color.set(palette.accent);
    mat.needle.color.set(palette.ink);
    mat.ring.color.set(worn.has('chrome') ? '#ffffff' : palette.metal);
    mat.ring.emissive.set(worn.has('chrome') ? '#4d5a66' : '#000000');
    mat.knob.color.set(worn.has('knobs') ? '#d8341f' : palette.metal);
    mat.tip.color.set(worn.has('firefly') ? '#d9ff6a' : palette.accent);
    for (const [id, meshes] of Object.entries(model.stickers)) for (const mesh of meshes) mesh.visible = worn.has(id);
    rim.color.set(palette.accent);
    lamp.color.set(palette.accent);
  }

  // Шкала. Говорит диджей: вместо делений ON AIR. Один трек на повторе: справа горит единица
  const ON_AIR = ['###.#..#...###.#.###', '#.#.##.#...#.#.#.#.#', '#.#.#.##...###.#.##.', '#.#.#..#...#.#.#.#.#', '###.#..#...#.#.#.#.#'];
  let label = '';
  function drawDial(palette) {
    const { ctx } = tex.dial;
    fill(tex.dial, label === 'ON AIR' ? '#d8341f' : palette.accent);
    if (label === 'ON AIR') {
      // Буквы кубиками 2 на 2: шрифт в маленьком окне слипался
      ctx.fillStyle = '#f4f4ec';
      ON_AIR.forEach((row, y) => [...row].forEach((dot, x) => { if (dot === '#') ctx.fillRect(28 + x * 2, 2 + y * 2, 2, 2); }));
    } else {
      ctx.fillStyle = palette.bodyDark;
      for (let x = 3; x < 96; x += 6) ctx.fillRect(x, x % 4 === 1 ? 5 : 8, 1, 9);
      ctx.fillRect(0, 13, 96, 1);
      if (label) {
        ctx.fillRect(80, 0, 16, 14);
        ctx.fillStyle = '#f4f4ec'; // единица кубиками: буква шрифта на такой шкале превращалась в точку
        for (const [x, y, w, h] of [[84, 4, 3, 2], [87, 2, 4, 8], [84, 10, 10, 2]]) ctx.fillRect(x, y, w, h);
      }
    }
    tex.dial.texture.needsUpdate = true;
  }

  // На кассете наклейка: обложка трека, а если её нет, сами обои
  function drawTape() {
    const { palette, image, cover } = look;
    const { ctx } = tex.tape;
    fill(tex.tape, palette.metal);
    const art = cover ?? image;
    if (art) {
      const height = Math.min(art.height, art.width * 28 / 44);
      ctx.drawImage(art, 0, (art.height - height) * 0.35, art.width, height, 2, 2, 44, 28);
    }
    if (model.screen && damage.of(modelName).broken) fill(tex.tape, '#0a0e10'); // экран погас
    if (!model.screen) { // у телевизора вместо кассеты экран, катушки ему ни к чему
      ctx.fillStyle = palette.bodyDark;
      ctx.fillRect(12, 23, 24, 7);
      ctx.fillStyle = palette.ink;
      ctx.fillRect(15, 24, 4, 4);
      ctx.fillRect(29, 24, 4, 4);
    }
    cracksOn('tape');
    tex.tape.texture.needsUpdate = true;
  }

  // Помехи вместо картинки на кассете
  function drawNoise() {
    const { ctx } = tex.tape;
    for (let y = 2; y < 30; y += 2) {
      for (let x = 2; x < 46; x += 2) {
        const light = Math.floor(Math.random() * 170);
        ctx.fillStyle = `rgb(${light} ${light} ${light})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
    cracksOn('tape');
    tex.tape.texture.needsUpdate = true;
  }

  // ---------- Ноты ----------
  const head = new THREE.IcosahedronGeometry(0.17, 0).scale(1.25, 0.9, 0.8);
  const stem = box(0.06, 0.62, 0.06);
  const flag = box(0.26, 0.09, 0.06);
  const beam = box(0.58, 0.11, 0.06);
  const bar = box(0.36, 0.08, 0.06);
  const slash = box(0.44, 0.08, 0.06);
  const notes = [];
  let sinceNote = 0;

  function spawnNote() {
    const note = new THREE.Group();
    const double = Math.random() < 0.4;
    const color = look.worn.has('rainbow') ? rainbow[Math.floor(Math.random() * rainbow.length)] : mat.note;
    for (const x of double ? [-0.26, 0.26] : [0]) {
      add(head, color, x - 0.15, -0.3, 0, note);
      add(stem, color, x, 0, 0, note);
    }
    if (double) add(beam, color, 0, 0.3, 0, note);
    else add(flag, color, 0.12, 0.24, 0, note).rotation.z = -0.6;
    // Вылетает из динамика, даже если радио сейчас повёрнуто
    const cone = model.cones[Math.floor(Math.random() * model.cones.length)];
    note.position.copy(cone.getWorldPosition(new THREE.Vector3()));
    const drift = -note.position.x * 0.1 + (Math.random() - 0.5) * 0.25;
    // Список на повторе: нота долетает до середины пути и возвращается, как бумеранг
    const home = repeat === 'list' ? note.position.clone() : null;
    notes.push({ note, age: 0, drift, phase: Math.random() * 6, home });
    note.scale.setScalar(0.01);
    scene.add(note);
  }

  // На паузе радио спит: вместо нот вылетают Z
  let asleep = 0;
  let sinceSnore = 0;
  function snore(dt, sleeping) {
    asleep = sleeping ? asleep + dt : 0;
    sinceSnore += dt;
    if (asleep < 6 || sinceSnore < 2.6) return;
    sinceSnore = 0;
    const note = new THREE.Group();
    for (const y of [-0.17, 0.17]) add(bar, mat.note, 0, y, 0, note);
    add(slash, mat.note, 0, 0, 0, note).rotation.z = 0.75;
    note.position.copy(model.cones[0].getWorldPosition(new THREE.Vector3()));
    notes.push({ note, age: 0, drift: 0.15 - note.position.x * 0.1, phase: 0, home: null, snore: true });
    note.scale.setScalar(0.01);
    scene.add(note);
  }

  let repeat = null;
  function moveNotes(dt, playing, hit, night) {
    const pace = 1 - night * 0.45; // ночью ноты плывут медленнее
    // Нота готова через min секунд и ждёт удара баса. Нет ударов (эмбиент): вылетит сама к max
    const [min, max] = getNotePause();
    if (playing) sinceNote += dt;
    if (playing && ((hit && sinceNote >= min) || sinceNote >= max)) {
      spawnNote();
      sinceNote = 0;
    }
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      n.age += dt * pace;
      const life = n.age / 4.2;
      if (life >= 1) {
        scene.remove(n.note); // геометрия и материал общие, удалять их нельзя
        notes.splice(i, 1);
        continue;
      }
      if (n.home && life > 0.5) n.note.position.lerp(n.home, 1 - Math.exp(-dt * pace * 2.6));
      else {
        n.note.position.y += dt * pace * 0.68;
        n.note.position.z += dt * pace * Math.max(0, 0.9 - n.age);
        n.note.position.x += dt * pace * (n.drift + Math.cos(n.age * 2.6 + n.phase) * 0.35);
      }
      n.note.rotation.y = Math.sin(n.age * 2 + n.phase) * (n.snore ? 0.3 : 0.8);
      n.note.rotation.z = Math.sin(n.age * 2.6 + n.phase) * 0.2;
      n.note.scale.setScalar(Math.min(1, n.age * 4, (1 - life) * 6) * 0.95);
    }
  }

  // ---------- Осколки и дым ----------
  const splinter = new THREE.TetrahedronGeometry(0.09, 0);
  const puff = new THREE.IcosahedronGeometry(0.13, 0);
  const bits = [];
  function throwBit(geometry, material, point, speed, life, gravity) {
    const mesh = add(geometry, material, point.x, point.y, point.z, scene);
    bits.push({ mesh, speed, life, age: 0, gravity, spin: Math.random() * 14 - 7 });
  }
  function scatter(point, count) {
    for (let i = 0; i < count; i++) {
      const speed = new THREE.Vector3((Math.random() - 0.5) * 3.4, Math.random() * 2.8 + 0.4, Math.random() * 1.8 + 0.4);
      throwBit(splinter, [mat.metal, mat.paper, mat.dark, mat.accent][i % 4], point, speed, 1.4, 7);
    }
  }
  let sincePuff = 0;
  function moveBits(dt, broken) {
    sincePuff += dt;
    if (broken && sincePuff > 0.45) {
      sincePuff = 0;
      const from = model.group.localToWorld(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.7, 0));
      throwBit(puff, mat.smoke, from, new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.8, 0.1), 2, 0);
    }
    for (let i = bits.length - 1; i >= 0; i--) {
      const bit = bits[i];
      bit.age += dt;
      if (bit.age >= bit.life) {
        scene.remove(bit.mesh);
        bits.splice(i, 1);
        continue;
      }
      bit.speed.y -= bit.gravity * dt;
      bit.mesh.position.addScaledVector(bit.speed, dt);
      bit.mesh.rotation.x += bit.spin * dt;
      bit.mesh.rotation.y += bit.spin * 0.7 * dt;
      bit.mesh.scale.setScalar(Math.min(1.4, 0.5 + bit.age) * Math.min(1, (bit.life - bit.age) * 2.5));
    }
  }

  // ---------- Осмотр предмета мышкой ----------
  const spin = { x: REST.x, y: REST.y, vx: 0, vy: 0, held: false, idle: 99 };
  let turned = 0; // сколько накрутили рукой, в радианах
  let behind = 0; // сколько секунд радио стоит к нам спиной
  let flinch = 0; // вздрагивает от тычка
  const grab = {
    start() { spin.held = true; spin.vx = spin.vy = 0; },
    move(dx, dy) {
      spin.y += (spin.vy = dx * 0.012);
      turned += Math.abs(spin.vy);
      if (turned >= Math.PI * 2) {
        turned -= Math.PI * 2;
        onAct('turns');
      }
      spin.x = Math.max(-1.2, Math.min(1.2, spin.x + (spin.vx = dy * 0.012)));
    },
    end() { spin.held = false; spin.idle = 0; },
  };

  // Попал ли курсор в ручку громкости (координаты внутри окна)
  const ray = new THREE.Raycaster();
  // Луч задевает и спрятанные вещи, их пропускаем
  function shown(object) {
    for (let o = object; o; o = o.parent) if (!o.visible) return false;
    return true;
  }
  function strike(x, y) {
    ray.setFromCamera(new THREE.Vector2((x / view.width) * 2 - 1, 1 - (y / view.height) * 2), camera);
    return ray.intersectObject(model.group, true).find(({ object }) => shown(object));
  }
  function overKnob(x, y) {
    const object = strike(x, y)?.object;
    return Boolean(object) && (object === model.volume || object.parent === model.volume);
  }
  // Ткнули, а не покрутили. Возвращает, что вышло: null (мимо), 'hit', 'warning', 'broken' или 'fixed'
  function poke(x, y) {
    const found = strike(x, y);
    if (!found) return null;
    flinch = 1;
    const { object, face, uv, point } = found;
    const material = Array.isArray(object.material) ? object.material[face.materialIndex] : object.material;
    const on = ['front', 'back', 'tape'].find((name) => mat[name] === material);
    const event = damage.hit(modelName, on && uv ? { on, x: uv.x * tex[on].width, y: (1 - uv.y) * tex[on].height } : null);
    scatter(point, event === 'broken' ? 26 : event === 'fixed' ? 0 : 3);
    if (event === 'broken') onAct(`wreck:${modelName}`);
    if (event === 'fixed') onAct('repairs');
    paint();
    return event;
  }

  function turn(dt, time) {
    if (!spin.held) {
      spin.idle += dt;
      const brake = Math.exp(-dt * 3);
      spin.y += (spin.vy *= brake);
      spin.x += (spin.vx *= brake);
      if (spin.idle > 4) {
        // Плавно назад лицом, кратчайшим путём
        spin.y = Math.atan2(Math.sin(spin.y), Math.cos(spin.y));
        const ease = 1 - Math.exp(-dt * 1.6);
        spin.y += (Math.sin(time * 0.5) * 0.6 - spin.y) * ease;
        spin.x += (REST.x - spin.x) * ease;
      }
    }
    // Бросок: полный оборот, быстро в начале и мягко в конце
    rolling = Math.max(0, rolling - dt / 1.1);
    const thrown = 1 - rolling ** 3;
    radio.rotation.set(spin.x, spin.y + thrown * Math.PI * 2, 0);
    for (const axis of ['x', 'y']) model.die.rotation[axis] = (dieAt[axis] - rolling ** 3 * 5) * Math.PI / 2;
  }

  // Новый трек в режиме «вразброс»: радио бросает само себя, как кубик
  let rolling = 0;
  const dieAt = { x: 0, y: 0 };
  function roll() {
    if (spin.held || rolling > 0 || damage.of(modelName).broken) return;
    rolling = 1;
    dieAt.x = Math.floor(Math.random() * 4);
    dieAt.y = Math.floor(Math.random() * 4);
  }

  // ---------- Кадр ----------
  let previous = 0;
  let needleAt = 0.5;
  let volumeAt = 0.5;
  let lean = 1;
  let tilt = 0;
  let night = null;
  let noisy = false;
  let keyAt = 0;
  let discAt = 0;
  let red = 0;
  let wreck = 0; // 0 целое, 1 развалилось: детали едут на места плавно
  let wreckOf = '';
  let awake = true;
  let wake = () => {};
  function run(getStatus) {
    // Между кадрами спим по таймеру. Без него на экране 165 Гц браузер будил бы нас 165 раз в секунду ради 30 кадров
    let timer;
    let due = 0;
    const plan = (fps) => {
      clearTimeout(timer);
      const now = performance.now();
      due = Math.max(due + 1000 / fps, now);
      timer = setTimeout(() => requestAnimationFrame(frame), due - now - 4);
    };
    wake = () => plan(FPS);
    const frame = (now) => {
      if (!awake) return;
      const dt = Math.min(0.1, (now - previous) / 1000);
      previous = now;
      const { playing, progress, volume, bass, mid, high, hit, noise, dark, signal, shuffle, dj, sleeping, ...status } = getStatus(dt);
      const time = now / 1000;
      repeat = status.repeat;
      const lively = playing && noise === 0 && !isCalm(); // спокойный режим без рывков
      const nextLabel = dj ? 'ON AIR' : repeat === 'track' ? '1' : '';
      if (nextLabel !== label && look.palette) {
        label = nextLabel;
        drawDial(look.palette);
      }
      turn(dt, time);
      // Темнеет плавно, но при запуске сразу
      night = night === null ? Number(dark) : night + (Number(dark) - night) * Math.min(1, dt);
      ambient.intensity = 1.1 - night * 0.7;
      key.intensity = 3 - night * 2.1;
      lamp.intensity = night * (2.5 + mid * 4);
      // Чужая волна: свет медленно наливается красным
      red += (Number(signal) - red) * Math.min(1, dt * 2.5);
      for (const light of [ambient, key]) light.color.setRGB(1, 1 - red * 0.85, 1 - red * 0.88);
      const { broken } = damage.of(modelName);
      if (wreckOf !== modelName) wreck = Number(broken); // другой корпус: он сломан или цел сразу, без анимации
      wreckOf = modelName;
      wreck += (Number(broken) - wreck) * Math.min(1, dt * 9);
      moveBits(dt, broken);
      moveNotes(dt, playing && noise === 0 && !broken && !dj, hit, night);
      snore(dt, sleeping && !broken);
      // Диджей говорит: динамики шевелятся, как губы
      const voice = dj && playing ? Math.abs(Math.sin(time * 11) * Math.sin(time * 3.7)) * 0.8 : 0;
      const push = Math.max(bass, voice);
      model.phones.visible = dj || look.worn.has('headphones');
      for (const cone of model.cones) {
        cone.scale.setScalar(1 + push * 0.09 + mid * 0.03); // больше нельзя: мембрана закроет ободок
        cone.position.z = cone.userData.z + push * 0.07 + wreck * (model.pop ?? 0) * (1 + Math.sin(time * 5) * 0.08);
        cone.rotation.x = wreck * (model.pop ?? 0) * 0.7;
      }
      model.springs.forEach((spring, i) => {
        spring.visible = wreck > 0.05;
        spring.scale.z = Math.max(0.01, model.cones[i].position.z - spring.position.z);
      });
      if (model.ribbon) {
        model.ribbon.visible = wreck > 0.05;
        model.ribbon.scale.y = Math.max(0.01, wreck);
        model.ribbon.rotation.z = Math.sin(time * 1.7) * 0.06;
      }
      model.tuner.position.y = model.tuner.userData.y - wreck * 0.16;
      model.tuner.rotation.z = wreck * 0.5;
      // На ударе корпус подпрыгивает и заваливается то влево, то вправо
      if (hit) lean = lean > 0 ? -1 : 1;
      tilt += (lean * bass * 0.05 - tilt) * Math.min(1, dt * 18);
      radio.position.y = bass * 0.1;
      radio.rotation.z = tilt + (Math.random() - 0.5) * noise * 0.09 - wreck * 0.09;
      flinch *= Math.exp(-dt * 7);
      radio.position.x = (Math.random() - 0.5) * noise * 0.06 + Math.sin(time * 45) * flinch * 0.07;
      // Один трек на повторе: иногда радио заедает, как пластинку
      if (lively && repeat === 'track' && time % 6 < 0.6 && Math.floor(time * 9) % 2) radio.rotation.y -= 0.13;
      behind = Math.cos(spin.y) < -0.6 ? behind + dt : 0;
      if (behind >= STARE && behind - dt < STARE) onAct('stares');
      keyAt += dt * (!playing ? 0.3 : repeat === 'list' ? 6 : 1.6);
      model.key.rotation.x = keyAt;
      if (playing) discAt -= dt * 3.4;
      model.disc.rotation.z = discAt;
      for (const pupil of model.pupils) {
        pupil.position.x = pupil.userData.x + Math.sin(time * 1.3) * 0.045 + flinch * Math.sin(time * 40) * 0.04;
        pupil.position.y = -0.03 + Math.cos(time * 1.9) * 0.03 + bass * 0.06;
      }
      // Середина зажигает шкалу, верха трясут антенну
      const shine = 0.6 + night * 0.35 + (playing ? mid * 0.6 : 0);
      mat.dial.color.setScalar(noise > 0 ? 0.35 + Math.random() * 0.6 : shine);
      model.tips.forEach((tip, i) => tip.scale.setScalar(look.worn.has('firefly') ? 1.7 + Math.sin(time * 2.4 + i * 2) * 0.4 : 1));
      if (red > 0.02) mat.dial.color.lerp(RED, red);
      if (broken) mat.dial.color.setScalar(0.25);
      else if (dj) mat.dial.color.setScalar(isCalm() || time % 1 < 0.65 ? 1 : 0.55);
      // Разбитый телевизор изредка пытается ожить. В спокойном режиме не мерцает
      const snow = noise > 0 || (broken && model.screen && !isCalm() && time % 3 < 0.35);
      if (snow) drawNoise();
      else if (noisy) drawTape();
      noisy = snow;
      const shake = Math.sin(time * 38) * high * 0.09;
      model.antenna.rotation.z = model.antenna.userData.angle + shake + Math.sign(model.antenna.userData.angle) * wreck * model.droop;
      if (model.second) model.second.antenna.rotation.z = model.second.antenna.userData.angle - shake - wreck * 0.35;
      volumeAt += (volume - volumeAt) * Math.min(1, dt * 12);
      model.volume.rotation.y = (0.5 - volumeAt) * 4.8;
      if (noise > 0.2) needleAt += (Math.random() - needleAt) * 0.35; // стрелка ищет волну
      else if (lively && shuffle && time % 2.8 < 0.45) needleAt += (Math.floor(time / 2.8) * 0.618 % 1 - needleAt) * 0.4; // вразброс: стрелка скачет
      else needleAt += (progress - needleAt) * Math.min(1, dt * 4);
      model.dial.needle.visible = !dj;
      model.dial.needle.position.x = model.dial.from + needleAt * model.dial.width;
      model.tuner.rotation.y = -needleAt * 5;
      renderer.render(scene, camera);
      const calm = !playing && noise === 0 && !signal && notes.every((n) => n.snore) && rolling === 0 && bits.length === 0 && !broken && !spin.held && spin.idle > 4;
      plan(calm ? CALM_FPS : FPS);
    };
    wake();
  }

  // Спрятанное радио не рисуем совсем
  function setVisible(on) {
    if (on === awake) return;
    awake = on;
    if (on) wake();
  }

  // Снимок для фото. Холст тут же возвращаем как был, поэтому на экране ничего не мигнёт
  function shoot({ width, height }) {
    aim({ width, height, y: 0.3, z: 7.6 });
    renderer.render(scene, camera);
    const copy = new OffscreenCanvas(width, height);
    copy.getContext('2d').drawImage(canvas, 0, 0);
    aim({ ...view, width: view.width / PIXEL, height: view.height / PIXEL });
    renderer.render(scene, camera);
    return copy;
  }

  return { change, run, grab, overKnob, poke, roll, resize, setVisible, shoot };
}
