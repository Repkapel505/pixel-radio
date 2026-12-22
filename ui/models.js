// Корпуса радио. Все собраны из одних материалов, поэтому цвета обоев и предметы подходят любому.
import * as THREE from './vendor/three.module.js';

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

// Общие детали. root: группа, в которую складываем модель
function createKit(mat, root) {
  const add = (geometry, material, x, y, z, parent = root) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const facing = (geometry) => geometry.rotateX(Math.PI / 2); // цилиндр лицом к зрителю

  return {
    add,
    root,
    // crop: какая доля текстуры по ширине нужна, чтобы у узкого корпуса пиксели не сплющило
    body(w, h, d, x, y, z, crop = 1) {
      const geometry = new THREE.BoxGeometry(w, h, d, 4, 3, 1);
      const { uv } = geometry.attributes;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 0.5 + (uv.getX(i) - 0.5) * crop);
      const { shell, front, back } = mat;
      return add(geometry, [shell, shell, shell, shell, front, back], x, y, z);
    },
    // Динамик: десятигранник, круглее на PS1 было дорого
    speaker(r, x, y, z) {
      add(facing(new THREE.CylinderGeometry(r * 1.15, r * 1.24, 0.1, 10)), mat.ring, x, y, z);
      const cone = add(new THREE.CircleGeometry(r, 10), mat.cone, x, y, z + 0.06);
      cone.userData.z = cone.position.z;
      // Корпус за мембраной: без него на басах видно, что она висит в воздухе, а вылетевший динамик сзади пустой
      add(facing(new THREE.CylinderGeometry(r, r, 0.2, 10)), mat.dark, 0, 0, -0.12, cone);
      return cone;
    },
    knob(r, x, y, z) {
      const knob = add(new THREE.CylinderGeometry(r, r + 0.02, 0.18, 9), mat.knob, x, y, z);
      knob.rotation.x = Math.PI / 2;
      add(box(0.05, 0.03, r * 0.9), mat.accent, 0, 0.1, -r * 0.45, knob);
      return knob;
    },
    // Шкала со стрелкой
    dial(w, x, y, z) {
      add(box(w + 0.1, 0.3, 0.06), mat.dark, x, y, z);
      add(new THREE.PlaneGeometry(w, 0.2), mat.dial, x, y, z + 0.04);
      const needle = add(box(0.035, 0.24, 0.02), mat.needle, x, y, z + 0.06);
      return { needle, from: x - w / 2 + 0.03, width: w - 0.06 };
    },
    // Окошко кассеты: тут живёт обложка. edge: насколько тёмная подложка шире картинки
    tape(w, h, x, y, z, edge = 0.1) {
      add(box(w + edge, h + edge, 0.08), mat.dark, x, y, z);
      add(new THREE.PlaneGeometry(w, h), mat.tape, x, y, z + 0.05);
    },
    antenna(length, thick, material, x, y, z, angle) {
      const antenna = new THREE.Group();
      antenna.position.set(x, y, z);
      antenna.rotation.z = angle;
      antenna.userData.angle = angle;
      root.add(antenna);
      add(new THREE.CylinderGeometry(thick * 0.85, thick, length, 5), material, 0, length / 2, 0, antenna);
      const tip = add(new THREE.IcosahedronGeometry(Math.max(0.06, thick), 0), mat.tip, 0, length + 0.02, 0, antenna);
      // Ночной колпак надет на самый кончик
      const cap = new THREE.Group();
      cap.position.y = length + 0.04;
      antenna.add(cap);
      add(new THREE.CylinderGeometry(0.15, 0.15, 0.09, 7), mat.paper, 0, 0, 0, cap);
      add(new THREE.ConeGeometry(0.13, 0.34, 7), mat.red, 0, 0.2, 0, cap);
      add(new THREE.IcosahedronGeometry(0.06, 0), mat.paper, 0, 0.4, 0, cap);
      return { antenna, tip, cap };
    },
    // Пружина за динамиком: видна, когда он вылетел. Растёт из корпуса вслед за ним
    spring(cone) {
      const spring = new THREE.Group();
      spring.position.set(cone.position.x, cone.position.y, cone.position.z);
      for (let i = 0; i < 5; i++) add(new THREE.TorusGeometry(0.13, 0.025, 4, 7), mat.metal, 0, 0, i / 5, spring);
      root.add(spring);
      return spring;
    },
    // Вещи за дела с радио. Для каждой: где она на этом корпусе
    gear({ patch, windup, polaroid, googly, hammer, dice, record, headset }) {
      const group = ([x, y, z], turn = 0) => {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        g.rotation.z = turn;
        root.add(g);
        return g;
      };
      const plaster = group(patch, 0.5);
      add(box(0.36, 0.12, 0.02), mat.plaster, 0, 0, 0, plaster);
      add(box(0.12, 0.12, 0.03), mat.paper, 0, 0, 0, plaster);
      // Ключ торчит из левого бока и медленно вертится
      const key = group(windup);
      add(new THREE.CylinderGeometry(0.04, 0.04, 0.26, 5).rotateZ(Math.PI / 2), mat.metal, -0.13, 0, 0, key);
      for (const side of [-1, 1]) add(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 7).rotateX(Math.PI / 2), mat.brass, -0.32, side * 0.14, 0, key);
      const card = group(polaroid, -0.18);
      add(box(0.44, 0.52, 0.03), mat.paper, 0, 0, 0, card);
      add(new THREE.PlaneGeometry(0.36, 0.32), mat.tape, 0, 0.05, 0.02, card);
      // Молоток вошёл в крышку, ручка торчит
      const tool = group(hammer, 0.35);
      add(box(0.44, 0.2, 0.2), mat.metal, 0, 0, 0, tool);
      add(box(0.08, 0.62, 0.08), mat.plaster, 0, 0.4, 0, tool);
      const face = group(googly);
      const pupils = [-0.14, 0.14].map((x) => {
        add(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 9).rotateX(Math.PI / 2), mat.paper, x, 0, 0, face);
        const pupil = add(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 7).rotateX(Math.PI / 2), mat.black, x, 0, 0.035, face);
        pupil.userData.x = x;
        return pupil;
      });
      // Кубик: точки только на трёх гранях, которые видно чаще всего, и напротив них
      const die = group(dice, 0.2);
      const size = dice[3] ?? 0.28;
      add(box(size, size, size), mat.paper, 0, 0, 0, die);
      const pip = box(size * 0.24, size * 0.24, size * 0.24);
      const [near, far] = [size * 0.27, size * 0.42];
      for (const side of [-1, 1]) {
        for (const [x, y] of [[-near, near], [0, 0], [near, -near]]) add(pip, mat.black, x, y, side * far, die);
        for (const at of [-near, near]) add(pip, mat.black, side * far, at, at, die);
        add(pip, mat.black, 0, side * far, 0, die);
      }
      // Пластинка торчит из прорези в правом боку. Бумажная метка нужна, чтобы было видно вращение
      const disc = group(record);
      const r = record[3];
      add(facing(new THREE.CylinderGeometry(r, r, 0.05, 14)), mat.vinyl, 0, 0, 0, disc);
      add(facing(new THREE.CylinderGeometry(r * 0.4, r * 0.4, 0.08, 9)), mat.red, 0, 0, 0, disc);
      for (const turn of [0, Math.PI]) {
        const shine = add(box(0.03, r * 0.4, 0.07), mat.metal, Math.sin(turn) * r * 0.7, Math.cos(turn) * r * 0.7, 0, disc);
        shine.rotation.z = -turn;
      }
      const phones = this.headset(headset);
      const own = { patch: [plaster], windup: [key], polaroid: [card], hammer: [tool], googly: [face], dice: [die], record: [disc], headphones: [phones] };
      return { key, pupils, die, disc, phones, gear: own };
    },
    // Наушники с микрофоном. top: высота прямой дужки, arch: [центр, высота] круглой. mic: наушники уже есть, нужен один микрофон
    headset({ x, y, z, r = 0.3, top, arch, mic }) {
      const set = new THREE.Group();
      set.position.z = z;
      root.add(set);
      if (!mic) {
        for (const side of [-1, 1]) {
          add(new THREE.CylinderGeometry(r, r, 0.14, 9).rotateZ(Math.PI / 2), mat.red, side * x, y, 0, set);
          add(new THREE.CylinderGeometry(r * 0.6, r * 0.6, 0.2, 9).rotateZ(Math.PI / 2), mat.vinyl, side * x, y, 0, set);
          const high = top ?? arch[0];
          if (high > y) add(box(0.06, high - y, 0.06), mat.vinyl, side * x, (high + y) / 2, 0, set);
        }
        if (arch) add(new THREE.TorusGeometry(x, 0.04, 4, 12, Math.PI).scale(1, arch[1] / x, 1), mat.vinyl, 0, arch[0], 0, set);
        else add(box(x * 2 + 0.06, 0.06, 0.06), mat.vinyl, 0, top, 0, set);
      }
      // Микрофон на ножке: от левого уха вперёд и к середине
      const front = 0.62 - z;
      add(box(0.05, 0.05, front), mat.metal, -x, y - r * 0.8, front / 2, set);
      const arm = add(box(0.5, 0.05, 0.05), mat.metal, -x + 0.23, y - r * 0.8 - 0.06, front, set);
      arm.rotation.z = -0.25;
      add(new THREE.IcosahedronGeometry(0.1, 0), mat.vinyl, -x + 0.5, y - r * 0.8 - 0.13, front, set);
      return set;
    },
    stickers(bolt, skull) {
      const plane = (material, size, x, y, z) => add(new THREE.PlaneGeometry(size, size), material, x, y, z);
      const front = plane(mat.bolt, bolt.size, bolt.x, bolt.y, bolt.z);
      front.rotation.z = -0.15;
      const sides = [-1, 1].map((side) => {
        const mesh = plane(mat.skull, skull.size, side * skull.x, skull.y, 0);
        mesh.rotation.y = side * Math.PI / 2;
        return mesh;
      });
      return { bolt: [front], skull: sides };
    },
  };
}

const BUILDERS = {
  boombox(kit, mat) {
    const { add } = kit;
    kit.body(3, 1.64, 0.8, 0, 0, 0);
    const cones = [-0.93, 0.93].map((x) => kit.speaker(0.45, x, -0.2, 0.44));
    kit.tape(0.62, 0.44, 0, -0.17, 0.42);
    const dial = kit.dial(1.8, -0.42, 0.57, 0.41);
    const volume = kit.knob(0.19, 0.8, 0.57, 0.47);
    const tuner = kit.knob(0.14, 1.23, 0.57, 0.47);
    for (let i = 0; i < 5; i++) add(box(0.13, 0.07, 0.14), i === 0 ? mat.accent : mat.metal, -0.32 + i * 0.16, 0.85, 0.2);
    for (const side of [-1, 1]) {
      add(box(0.12, 0.42, 0.16), mat.dark, side * 1.25, 0.98, -0.1);
      add(box(0.4, 0.08, 0.6), mat.dark, side * 1.05, -0.85, 0);
    }
    add(box(2.62, 0.13, 0.18), mat.dark, 0, 1.22, -0.1);
    return {
      cones, dial, volume, tuner, pop: 0.6, droop: 0,
      ...kit.antenna(0.78, 0.042, mat.metal, 1.38, 0.8, -0.32, -0.2),
      ...kit.gear({ patch: [-0.42, 0.27, 0.41], windup: [-1.5, 0.45, 0], polaroid: [0.78, 1.02, 0.12], googly: [0, 1.33, 0.02], hammer: [-0.72, 0.86, 0.18], dice: [1.24, 0.96, 0.2], record: [1.5, -0.35, -0.32, 0.44], headset: { x: 1.62, y: -0.25, z: 0.035, r: 0.3, top: 0.88 } }),
      stickers: kit.stickers({ size: 0.32, x: 0, y: -0.64, z: 0.41 }, { size: 0.62, x: 1.51, y: -0.1 }),
    };
  },

  // Ламповый приёмник: деревянная арка с одним большим динамиком
  tube(kit, mat) {
    const { add } = kit;
    kit.body(2.6, 1.15, 0.9, 0, -0.33, 0);
    const arch = (r, depth) => new THREE.CylinderGeometry(r, r, depth, 12, 1, false, Math.PI / 2, Math.PI)
      .rotateX(Math.PI / 2).scale(1, 0.76, 1);
    add(arch(1.3, 0.9), mat.shell, 0, 0.24, 0);
    add(arch(1.36, 0.1), mat.dark, 0, 0.24, -0.42);
    const cones = [kit.speaker(0.42, 0, 0.55, 0.49)];
    // Рёбра по бокам динамика, как у старых «соборных» приёмников
    for (const side of [-1, 1]) {
      add(box(0.07, 0.5, 0.06), mat.dark, side * 0.68, 0.5, 0.46);
      add(box(0.07, 0.3, 0.06), mat.dark, side * 0.86, 0.42, 0.46);
      add(box(0.36, 0.1, 0.7), mat.dark, side * 0.98, -0.95, 0);
    }
    const dial = kit.dial(1.9, 0, -0.27, 0.46);
    kit.tape(0.5, 0.32, 0, -0.67, 0.46);
    const volume = kit.knob(0.18, -0.9, -0.67, 0.53);
    const tuner = kit.knob(0.18, 0.9, -0.67, 0.53);
    return {
      cones, dial, volume, tuner, pop: 0.75, droop: 0.1,
      ...kit.antenna(0.9, 0.04, mat.metal, 1.05, 0.75, -0.35, -0.3),
      ...kit.gear({ patch: [-0.5, -0.72, 0.46], windup: [-1.3, -0.25, 0], polaroid: [-1.12, 0.32, 0.48], googly: [0, 1.2, 0.48], hammer: [-0.66, 1.02, 0], dice: [0.42, 1.3, -0.04], record: [1.3, -0.45, -0.38, 0.42], headset: { x: 1.42, y: 0.36, z: 0.2, r: 0.27, arch: [0.24, 1.1] } }),
      stickers: kit.stickers({ size: 0.28, x: 0.52, y: -0.68, z: 0.46 }, { size: 0.62, x: 1.31, y: -0.32 }),
    };
  },

  // Полевая рация: узкая, толстая антенна, всё лицо в болтах
  walkie(kit, mat) {
    const { add } = kit;
    kit.body(1.5, 2, 0.62, 0, -0.05, 0, 0.42);
    const cones = [kit.speaker(0.42, 0, 0.17, 0.35)];
    const dial = kit.dial(1.1, 0, 0.75, 0.32);
    kit.tape(0.5, 0.36, 0, -0.62, 0.33);
    const volume = kit.knob(0.15, -0.54, -0.62, 0.38);
    const tuner = kit.knob(0.12, 0.54, -0.62, 0.38);
    add(box(0.1, 0.62, 0.3), mat.accent, -0.79, 0.35, 0); // кнопка «говорить»
    add(box(0.42, 0.14, 0.4), mat.dark, -0.3, 1.02, 0);
    add(new THREE.CylinderGeometry(0.13, 0.16, 0.2, 7), mat.metal, 0.46, 1.03, 0);
    add(box(0.5, 1, 0.1), mat.metal, 0, 0, -0.36); // клипса на ремень
    for (const x of [-0.66, 0.66]) for (const y of [-0.95, 0.85]) add(box(0.07, 0.07, 0.04), mat.metal, x, y, 0.32);
    return {
      cones, dial, volume, tuner, droop: 2,
      ...kit.antenna(0.62, 0.085, mat.dark, 0.46, 1.1, 0, -0.06),
      ...kit.gear({ patch: [-0.5, -0.28, 0.32], windup: [-0.75, -0.55, 0], polaroid: [0.76, 0.3, 0.33], googly: [-0.3, 1.16, 0.22], hammer: [-0.6, 1.0, -0.12], dice: [0.12, 1.09, 0.08, 0.24], record: [0.75, -0.55, -0.23, 0.36], headset: { x: 0.93, y: -0.1, z: -0.27, r: 0.2, top: 1.02 } }),
      stickers: kit.stickers({ size: 0.24, x: 0.5, y: -0.28, z: 0.32 }, { size: 0.5, x: 0.76, y: -0.35 }),
    };
  },

  // Пузатый телевизор: обложка во весь экран, рожки антенны и ножки
  tv(kit, mat) {
    const { add } = kit;
    kit.body(2.7, 1.85, 0.7, 0, 0.05, 0.1);
    // Кинескоп сзади сужается: цилиндр с четырьмя гранями это усечённая пирамида
    add(new THREE.CylinderGeometry(0.85, 1.3, 0.6, 4, 1).rotateY(Math.PI / 4).rotateX(-Math.PI / 2).scale(1.28, 0.88, 1), mat.dark, 0, 0.05, -0.54);
    kit.tape(1.72, 1.27, -0.4, 0.18, 0.46, -0.1); // экран уходит под рамку, а подложка спрятана за ним: иначе по рамке бежит чёрный пунктир
    for (const [w, h, x, y] of [[1.78, 0.09, -0.4, 0.84], [1.78, 0.09, -0.4, -0.48], [0.09, 1.4, -1.28, 0.18], [0.09, 1.4, 0.48, 0.18]]) add(box(w, h, 0.12), mat.metal, x, y, 0.49);
    const volume = kit.knob(0.18, 0.95, 0.62, 0.52);
    const tuner = kit.knob(0.18, 0.95, 0.14, 0.52);
    const cones = [kit.speaker(0.24, 0.95, -0.44, 0.48)];
    const dial = kit.dial(1.5, -0.4, -0.69, 0.46);
    for (const side of [-1, 1]) {
      const leg = add(new THREE.CylinderGeometry(0.07, 0.04, 0.42, 5), mat.dark, side * 0.95, -1.06, 0.1);
      leg.rotation.z = side * 0.25;
    }
    add(new THREE.CylinderGeometry(0.16, 0.24, 0.14, 8), mat.dark, 0, 1.04, 0);
    // Второй рожок такой же, но без колпака: колпак в инвентаре один
    const second = kit.antenna(0.95, 0.042, mat.metal, -0.05, 1.08, 0, 0.72);
    second.cap.removeFromParent();
    return {
      cones, dial, volume, tuner, screen: true, droop: 0.15, second, // больше нельзя: правый рожок ляжет за полароид
      ...kit.antenna(0.95, 0.042, mat.metal, 0.05, 1.08, 0, -0.72),
      ...kit.gear({ patch: [-1.22, 0.82, 0.56], windup: [-1.35, 0.1, 0.1], polaroid: [0.95, 1.2, 0.2], googly: [-0.4, 0.96, 0.5], hammer: [-1.05, 1.02, 0], dice: [0.47, 1.12, 0.1], record: [1.35, -0.45, -0.17, 0.42], headset: { x: 1.47, y: -0.5, z: 0.32, r: 0.27, top: 1.03 } }),
      stickers: kit.stickers({ size: 0.22, x: 0.57, y: -0.7, z: 0.46 }, { size: 0.5, x: 1.36, y: 0.1 }),
    };
  },

  // Карманный кассетник в наушниках: на басах качаются сами наушники
  player(kit, mat) {
    const { add } = kit;
    kit.body(1.42, 1.9, 0.5, 0, -0.2, 0, 0.5);
    kit.tape(0.98, 0.66, 0, 0.05, 0.26);
    const dial = kit.dial(1, 0, 0.55, 0.26);
    const volume = kit.knob(0.15, -0.42, -0.72, 0.32);
    const tuner = kit.knob(0.15, 0.42, -0.72, 0.32);
    add(box(0.3, 0.07, 0.04), mat.accent, 0, -0.45, 0.26);
    for (let i = 0; i < 4; i++) add(box(0.1, 0.16, 0.2), i === 0 ? mat.accent : mat.metal, 0.75, 0.42 - i * 0.24, 0);
    // Дужка наушников обнимает корпус сверху
    add(new THREE.TorusGeometry(1.32, 0.055, 4, 12, Math.PI).scale(1, 0.92, 1), mat.metal, 0, 0.1, -0.05);
    add(new THREE.TorusGeometry(1.34, 0.1, 4, 5, Math.PI * 0.4).rotateZ(Math.PI * 0.3).scale(1, 0.92, 1), mat.dark, 0, 0.1, -0.05);
    const cones = [-1.32, 1.32].map((x) => {
      add(new THREE.CylinderGeometry(0.38, 0.34, 0.2, 10).rotateX(Math.PI / 2), mat.dark, x, 0, -0.1);
      return kit.speaker(0.33, x, 0, 0.06);
    });
    // Плёнка, которая вываливается из разбитого плеера
    const ribbon = new THREE.Group();
    ribbon.position.set(0, -0.25, 0.32);
    kit.root.add(ribbon);
    let [px, py] = [-0.2, 0];
    for (let i = 0; i < 16; i++) {
      const [x, y] = [Math.sin(i * 1.15) * (0.18 + i * 0.022), -i * 0.085];
      const piece = add(box(Math.hypot(x - px, y - py) + 0.03, 0.05, 0.02), mat.tapeBrown, (x + px) / 2, (y + py) / 2, 0.03 + Math.cos(i) * 0.05, ribbon);
      piece.rotation.z = Math.atan2(y - py, x - px);
      [px, py] = [x, y];
    }
    // Провод от левого наушника к корпусу
    for (const [w, h, x, y] of [[0.04, 0.95, -1.32, -0.85], [0.95, 0.04, -0.86, -1.32], [0.04, 0.2, -0.4, -1.23]]) add(box(w, h, 0.04), mat.dark, x, y, 0);
    // Антенна отклонена назад, а молоток стоит спереди: иначе они протыкали дужку
    const mast = kit.antenna(0.6, 0.04, mat.metal, 0.5, 0.75, -0.15, -0.2);
    mast.antenna.rotation.x = -0.6;
    return {
      cones, dial, volume, tuner, droop: 0.4, ribbon,
      ...mast,
      ...kit.gear({ patch: [-0.5, -1, 0.26], windup: [-0.71, -0.55, 0], polaroid: [-0.6, 0.72, 0.28], googly: [0, 1.32, 0.08], hammer: [-0.45, 0.82, 0.15], dice: [0.12, 0.88, 0.06, 0.24], record: [0.71, -0.78, -0.17, 0.36], headset: { x: 1.32, y: 0, z: 0.1, mic: true } }),
      stickers: kit.stickers({ size: 0.24, x: 0, y: -0.86, z: 0.26 }, { size: 0.42, x: 0.72, y: -0.72 }),
    };
  },
};

// Все модели собираем сразу, на экране видна одна
export function createModels(mat, parent) {
  return Object.fromEntries(Object.entries(BUILDERS).map(([name, build]) => {
    const group = new THREE.Group();
    group.visible = false;
    parent.add(group);
    const kit = createKit(mat, group);
    const model = build(kit, mat);
    model.springs = model.pop ? model.cones.map((cone) => kit.spring(cone)) : [];
    model.tuner.userData.y = model.tuner.position.y;
    model.tips = [model.tip, model.second?.tip].filter(Boolean); // на каждом кончике свой светлячок
    Object.assign(model.stickers, model.gear, { nightcap: [model.cap] });
    return [name, { group, ...model }];
  }));
}
