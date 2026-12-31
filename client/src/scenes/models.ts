// คน ผู้ฟัง ปืน และของเก็บ: แต่ละชิ้นรวมเป็น mesh เดียวต่อวัสดุ แล้วใช้ instance ร่วมกันทั้งฉาก
import '@babylonjs/core/Meshes/instancedMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { ItemKind } from '@game/shared/messages.ts';
import type { WeaponId } from '@game/shared/weapons.ts';
import { model } from './art.ts';
import type { Look } from './scenery.ts';
import { Shape, type Vec } from './shape.ts';

const COATS: Vec[] = [[0.3, 0.32, 0.29], [0.24, 0.27, 0.34], [0.36, 0.29, 0.23], [0.27, 0.27, 0.28]];

export function createModels(scene: Scene, look: Look, high: boolean) {
  const materials = {
    cloth: look('cloth', 'cloth', { tint: [0.62, 0.6, 0.56], shine: 0.03, bump: 1.5 }),
    leather: look('leather', 'leather', { tint: [1.0, 0.92, 0.86], shine: 0.14, gloss: 28 }),
    skin: look('skin', 'skin', { tint: [1.25, 1.2, 1.12], shine: 0.12, gloss: 16, bump: 1.8 }),
    metal: look('metal', null, { tint: [0.16, 0.165, 0.18], shine: 0.42, gloss: 52 }),
    wood: look('wood', 'floor', { tint: [0.75, 0.5, 0.34], shine: 0.2, gloss: 36 }),
    dark: look('void', null, { tint: [0.015, 0.012, 0.012], shine: 0.3, gloss: 90 }),
    pistol: look('pistol', 'pistol', { tint: [1.15, 1.15, 1.2], shine: 0.5, gloss: 48 }),
    med: look('med', 'med', { tint: [1.1, 1.1, 1.1], shine: 0.2 }),
    crate: look('case', 'crate', { shine: 0.1 }),
  };
  // เห็นปืนตัวเองได้แม้ปิดไฟ
  materials.metal.emissiveColor.set(0.012, 0.014, 0.018);
  materials.pistol.emissiveColor.set(0.02, 0.022, 0.028);
  type Name = keyof typeof materials;
  type Pen = Record<Name, Shape>;
  const sides = high ? 12 : 8;
  const fine = high ? 1 : 3; // ตัวคูณระยะห่างวง

  /** วาดครั้งเดียว ใช้ซ้ำได้หลายตัว */
  const drawn = new Map<string, Mesh[]>();
  function part(name: string, draw: (pen: Pen) => void): Mesh[] {
    const old = drawn.get(name);
    if (old) return old;
    const pen = Object.fromEntries(Object.keys(materials).map((k) => [k, new Shape()])) as Pen;
    pen.cloth.tile = 0.35;
    pen.leather.tile = 0.4;
    pen.skin.tile = 0.5;
    pen.wood.tile = 0.5;
    draw(pen);
    const list = (Object.entries(pen) as [Name, Shape][]).filter(([, s]) => !s.empty).map(([k, s]) => {
      const m = s.mesh(`${name}-${k}`, materials[k], scene);
      m.isVisible = false;
      return m;
    });
    drawn.set(name, list);
    return list;
  }
  let serial = 0;
  function joint(parent: TransformNode | null, at: Vec): TransformNode {
    const j = new TransformNode(`joint-${serial++}`, scene);
    j.parent = parent;
    j.position.set(...at);
    return j;
  }
  function put(parts: Mesh[], parent: TransformNode, at: Vec = [0, 0, 0]): TransformNode {
    const j = joint(parent, at);
    for (const m of parts) {
      const i = m.createInstance(`${m.name}-${serial++}`);
      i.parent = j;
      i.isPickable = false;
    }
    return j;
  }

  // ---------------------------------------------------------------- ปืน (ลำกล้องชี้ +z)
  const guard = (s: Shape, z: number, y: number) =>
    s.tube([[0, y, z + 0.035], [0, y - 0.028, z + 0.03], [0, y - 0.033, z], [0, y - 0.026, z - 0.03]], [[0.004, 0.002], [0.004, 0.002], [0.004, 0.002], [0.004, 0.002]], { sides: 6 });
  const pistol = (far: boolean) =>
    part(far ? 'pistol' : 'own-pistol', (p) => p.pistol.model(model(far ? 'pistolFar' : 'pistol'), [0, -0.031, 0], [1, 1, 1], -Math.PI / 2));

  const rifle = (far: boolean) => part(far ? 'rifle' : 'own-rifle', ({ metal, wood, dark }) => {
    metal.plate([[-0.12, -0.018], [0.2, -0.018], [0.2, 0.034], [-0.12, 0.034]], 0.019);
    metal.tube([[0, 0.034, -0.115], [0, 0.037, 0.03], [0, 0.036, 0.185]], [[0.0175, 0.02], [0.018, 0.021], [0.0165, 0.019]], { sides: 14, square: 2.4 }); // ฝาครอบ
    metal.tube([[0, 0.03, 0.18], [0, 0.03, 0.57]], [[0.009, 0.009], [0.008, 0.008]], { sides: 12 });
    metal.tube([[0, 0.03, 0.565], [0, 0.03, 0.61]], [[0.0125, 0.0125], [0.0125, 0.0125]], { sides: 12, cap: false });
    dark.tube([[0, 0.03, 0.6], [0, 0.03, 0.606]], [[0.0115, 0.0115], [0.006, 0.006]], { sides: 10 });
    metal.tube([[0, 0.056, 0.2], [0, 0.056, 0.43]], [[0.009, 0.009], [0.009, 0.009]], { sides: 10 });
    metal.plate([[0.425, 0.022], [0.455, 0.022], [0.45, 0.066], [0.43, 0.066]], 0.011);
    metal.plate([[0.525, 0.03], [0.55, 0.03], [0.543, 0.085], [0.532, 0.085]], 0.004, 0.001); // ศูนย์หน้า
    metal.plate([[0.18, 0.05], [0.225, 0.05], [0.215, 0.068], [0.185, 0.064]], 0.012);
    for (const x of [-0.0065, 0.0065]) metal.plate([[0.183, 0.06], [0.195, 0.06], [0.193, 0.079], [0.185, 0.079]], 0.003, 0.001, x); // ศูนย์หลัง
    wood.tube([[0, 0.022, 0.205], [0, 0.02, 0.26], [0, 0.021, 0.37], [0, 0.025, 0.41]], [[0.022, 0.021], [0.026, 0.026], [0.024, 0.024], [0.018, 0.018]], { sides: 14, square: 2.8 });
    wood.tube([[0, 0.057, 0.225], [0, 0.057, 0.4]], [[0.014, 0.013], [0.013, 0.012]], { sides: 12 });
    // แม็กโค้ง
    const bend = [[0.082, 0.142, -0.015], [0.087, 0.147, -0.06], [0.101, 0.16, -0.105], [0.123, 0.18, -0.148], [0.15, 0.204, -0.184]];
    for (let i = 0; i < bend.length - 1; i++) {
      const [a, b, y] = bend[i];
      const [c, d, w] = bend[i + 1];
      metal.plate([[a, y], [b, y], [d, w], [c, w]], 0.0135, 0.003);
      metal.plate([[a - 0.001, y - 0.018], [b + 0.001, y - 0.018], [b + 0.003, y - 0.024], [a + 0.001, y - 0.024]], 0.0148, 0.001);
    }
    guard(metal, 0.045, -0.018);
    metal.tube([[0, -0.018, 0.045], [0, -0.03, 0.05], [0, -0.04, 0.044]], [[0.003, 0.004], [0.003, 0.003], [0.003, 0.002]], { sides: 6 });
    metal.tube([[0.018, 0.026, 0.09], [0.04, 0.028, 0.092]], [[0.005, 0.005], [0.006, 0.006]], { sides: 8 }); // คันรั้ง
    metal.plate([[-0.06, 0.004], [0.06, 0.012], [0.06, 0.02], [-0.06, 0.014]], 0.0215, 0.001); // คันบังคับการยิง
    wood.tube([[0, -0.012, -0.025], [0, -0.05, -0.038], [0, -0.1, -0.058]], [[0.014, 0.022], [0.0155, 0.021], [0.016, 0.023]], { sides: 12, square: 2.6, front: [0, 0, 1] });
    wood.plate([[-0.118, 0.026], [-0.118, -0.016], [-0.2, -0.03], [-0.2, 0.024]], 0.016, 0.006);
    wood.plate([[-0.198, 0.0245], [-0.198, -0.0295], [-0.36, -0.092], [-0.36, 0.012]], 0.0185, 0.008);
    metal.plate([[-0.358, 0.013], [-0.358, -0.093], [-0.366, -0.094], [-0.366, 0.014]], 0.019, 0.002);
  });

  const smg = (far: boolean) => part(far ? 'smg' : 'own-smg', ({ metal, wood, dark }) => {
    metal.tube([[0, 0.025, -0.125], [0, 0.025, 0.2]], [[0.021, 0.023], [0.021, 0.023]], { sides: 14, square: 2.6 });
    metal.plate([[-0.11, -0.022], [0.15, -0.022], [0.15, 0.012], [-0.11, 0.012]], 0.0165);
    metal.tube([[0, 0.025, 0.2], [0, 0.025, 0.3]], [[0.0085, 0.0085], [0.0085, 0.0085]], { sides: 12, cap: false });
    dark.tube([[0, 0.025, 0.291], [0, 0.025, 0.297]], [[0.0075, 0.0075], [0.004, 0.004]], { sides: 10 });
    metal.tube([[0, 0.025, 0.19], [0, 0.025, 0.215]], [[0.017, 0.017], [0.016, 0.016]], { sides: 14 });
    wood.tube([[0, 0.0, 0.135], [0, -0.004, 0.17], [0, 0.0, 0.2]], [[0.019, 0.017], [0.02, 0.019], [0.017, 0.015]], { sides: 12, square: 2.6 });
    metal.plate([[0.07, -0.02], [0.112, -0.02], [0.112, -0.05], [0.07, -0.05]], 0.0165, 0.003);
    metal.plate([[0.074, -0.05], [0.108, -0.05], [0.114, -0.215], [0.08, -0.215]], 0.0115, 0.003);
    metal.plate([[0.077, -0.213], [0.117, -0.213], [0.117, -0.224], [0.077, -0.224]], 0.0135, 0.002);
    guard(metal, 0.028, -0.022);
    metal.tube([[0, -0.02, 0.03], [0, -0.042, 0.028]], [[0.003, 0.004], [0.003, 0.002]], { sides: 6 });
    wood.tube([[0, -0.016, -0.028], [0, -0.06, -0.04], [0, -0.105, -0.055]], [[0.014, 0.02], [0.0155, 0.02], [0.0155, 0.022]], { sides: 12, square: 2.6, front: [0, 0, 1] });
    metal.tube([[0.02, 0.038, 0.11], [0.04, 0.04, 0.112]], [[0.005, 0.005], [0.006, 0.006]], { sides: 8 });
    for (const x of [-0.014, 0.014]) metal.tube([[x, 0.03, -0.12], [x, 0.024, -0.3]], [[0.004, 0.004], [0.004, 0.004]], { sides: 6 });
    metal.plate([[-0.3, 0.035], [-0.3, -0.06], [-0.31, -0.062], [-0.31, 0.037]], 0.02, 0.003);
    metal.plate([[0.178, 0.045], [0.194, 0.045], [0.189, 0.075], [0.183, 0.075]], 0.004, 0.001);
    for (const x of [-0.0065, 0.0065]) metal.plate([[-0.09, 0.045], [-0.075, 0.045], [-0.078, 0.071], [-0.087, 0.071]], 0.003, 0.001, x);
  });
  const barrel: Record<WeaponId, Vec> = { pistol: [0, 0.03, 0.174], rifle: [0, 0.03, 0.61], smg: [0, 0.025, 0.3] };
  const gun = (id: WeaponId, far: boolean) => (id === 'pistol' ? pistol(far) : id === 'rifle' ? rifle(far) : smg(far));
  const silencer = (far: boolean) => part(far ? 'silencer' : 'own-silencer', ({ metal, dark }) => {
    metal.tube([[0, 0, -0.08], [0, 0, 0.08]], [[0.0165, 0.0165], [0.0165, 0.0165]], { sides: 16 });
    dark.tube([[0, 0, 0.083], [0, 0, 0.0865]], [[0.006, 0.006], [0.005, 0.005]], { sides: 10 });
  });

  /** ปืนครบทุกกระบอกในมือ แสดงทีละกระบอก */
  function arsenal(parent: TransformNode, far = true) {
    const guns = Object.fromEntries(
      (['pistol', 'rifle', 'smg'] as const).map((id) => {
        const root = put(gun(id, far), parent);
        const [x, y, z] = barrel[id];
        return [id, { root, can: put(silencer(far), root, [x, y, z + 0.07]) }];
      }),
    ) as Record<WeaponId, { root: TransformNode; can: TransformNode }>;
    let shown = '';
    return {
      guns,
      show(weapon: WeaponId, suppressed: boolean) {
        const key = `${weapon}${suppressed}`;
        if (key === shown) return;
        shown = key;
        for (const [id, g] of Object.entries(guns)) {
          g.root.setEnabled(id === weapon);
          g.can.setEnabled(id === weapon && suppressed);
        }
      },
      muzzle: (weapon: WeaponId) => guns[weapon].can,
    };
  }

  // ---------------------------------------------------------------- แขนมุมมองที่หนึ่ง
  const wrinkle = (deep: number, seed = 0) => (along: number, angle: number) => (Math.sin(along * 80 + Math.sin(angle + seed) * 2.4) * 0.7 + Math.sin(along * 37 + angle * 2 + seed)) * deep;
  const finger = (s: Shape, path: Vec[], r = 0.0098) => s.tube(path, path.map((_, i) => [r * (1 - i * 0.05), r * (1 - i * 0.05)]), { sides: 8 });
  function sleeve(p: Pen, wrist: Vec, elbow: Vec) {
    const mid = (t: number): Vec => wrist.map((v, i) => v + (elbow[i] - v) * t) as Vec;
    p.cloth.color = [0.36, 0.38, 0.35];
    p.leather.color = [0.4, 0.38, 0.38];
    p.leather.tube([mid(-0.08), mid(0.02), mid(0.13)], [[0.029, 0.026], [0.032, 0.029], [0.037, 0.034]], { sides: 14 }); // ปลอกถุงมือ
    p.cloth.tube([0.1, 0.13, 0.22, 0.34, 0.5, 0.7, 1].map(mid), [[0.039, 0.037], [0.043, 0.04], [0.044, 0.042], [0.048, 0.045], [0.052, 0.05], [0.057, 0.055], [0.062, 0.06]], { sides: 18, bump: wrinkle(0.03), detail: 0.018 * fine });
  }
  /** ถุงมือขวากำด้าม g = กลางด้ามปืน */
  function rightHand(p: Pen, [x, y, z]: Vec) {
    const s = p.leather;
    s.color = [0.5, 0.48, 0.48];
    const at = (a: number, b: number, c: number): Vec => [x + a, y + b, z + c];
    s.tube([at(0.03, -0.045, -0.085), at(0.024, -0.02, -0.055), at(0.026, 0.005, -0.025), at(0.027, 0.006, 0.0)], [[0.024, 0.03], [0.022, 0.038], [0.016, 0.036], [0.012, 0.028]], { sides: 14, square: 2.4 });
    for (let i = 0; i < 3; i++) {
      const h = -0.002 - i * 0.021;
      finger(s, [at(0.03, h + 0.004, -0.018), at(0.031, h, 0.016), at(0.014, h - 0.002, 0.037), at(-0.012, h - 0.003, 0.034), at(-0.026, h - 0.003, 0.014)], 0.0108 - i * 0.0006);
    }
    finger(s, [at(0.028, 0.024, -0.008), at(0.027, 0.026, 0.032), at(0.015, 0.018, 0.055), at(0.003, 0.012, 0.056)]);
    finger(s, [at(0.012, 0.016, -0.05), at(-0.014, 0.024, -0.036), at(-0.025, 0.026, -0.008), at(-0.024, 0.024, 0.018)], 0.0115);
    sleeve(p, at(0.034, -0.055, -0.1), at(0.13, -0.24, -0.5));
  }
  const arms = {
    pistol: () => part('own-arms-pistol', (p) => {
      rightHand(p, [0, -0.03, -0.022]);
      // มือซ้ายประกบมือขวา
      const s = p.leather;
      s.tube([[-0.05, -0.115, -0.045], [-0.042, -0.08, -0.02], [-0.036, -0.05, 0.005], [-0.028, -0.038, 0.022]], [[0.024, 0.03], [0.018, 0.036], [0.014, 0.034], [0.011, 0.026]], { sides: 14, square: 2.4 });
      for (let i = 0; i < 4; i++) {
        const h = -0.026 - i * 0.02;
        finger(s, [[-0.034, h - 0.004, 0.006], [-0.02, h, 0.032], [0.008, h + 0.001, 0.037], [0.036, h + 0.004, 0.014], [0.04, h + 0.006, -0.006]], 0.0105 - i * 0.0005);
      }
      finger(s, [[-0.042, -0.045, -0.02], [-0.036, -0.014, 0.004], [-0.026, -0.004, 0.034]], 0.0112);
      sleeve(p, [-0.054, -0.13, -0.06], [-0.24, -0.3, -0.42]);
    }),
    rifle: () => part('own-arms-rifle', (p) => (rightHand(p, [0, -0.045, -0.036]), support(p, 0.29, -0.006))),
    smg: () => part('own-arms-smg', (p) => (rightHand(p, [0, -0.05, -0.038]), support(p, 0.168, -0.024))),
  };
  /** มือซ้ายหงายรองใต้ประกับ */
  function support(p: Pen, z: number, y: number) {
    const s = p.leather;
    s.tube([[-0.045, y - 0.052, z - 0.075], [-0.026, y - 0.03, z - 0.04], [-0.012, y - 0.018, z], [-0.012, y - 0.016, z + 0.03]], [[0.028, 0.024], [0.034, 0.019], [0.034, 0.014], [0.028, 0.011]], { sides: 14, square: 2.4, front: [0, 1, 0] });
    for (let i = 0; i < 4; i++) {
      const f = z - 0.03 + i * 0.022;
      finger(s, [[-0.008, y - 0.022, f], [0.02, y - 0.019, f + 0.004], [0.035, y + 0.004, f + 0.006], [0.031, y + 0.03, f + 0.006], [0.02, y + 0.042, f + 0.005]], 0.0102);
    }
    finger(s, [[-0.036, y - 0.022, z - 0.035], [-0.036, y + 0.008, z - 0.008], [-0.03, y + 0.032, z + 0.014]], 0.0115);
    sleeve(p, [-0.054, y - 0.064, z - 0.092], [-0.24, y - 0.26, z - 0.46]);
  }
  /** ปืนพร้อมแขนของตัวเอง */
  function viewmodel(parent: TransformNode) {
    const held = arsenal(parent, false);
    for (const id of ['pistol', 'rifle', 'smg'] as const) put(arms[id](), held.guns[id].root);
    return held;
  }

  // ---------------------------------------------------------------- ผู้เล่น สูง 1.7 ม. เท่าทรงกระบอกที่ใช้คิดการโดนยิง
  const THIGH = 0.42;
  const HIP = 0.88;
  function person(id: number) {
    const coat = COATS[id % COATS.length];
    const tag = id % COATS.length;
    const root = joint(null, [0, 0, 0]);
    const pelvis = joint(root, [0, HIP, 0]);
    const chest = put(part(`chest${tag}`, ({ cloth, leather, metal }) => {
      cloth.color = coat;
      cloth.tube([[0, -0.13, 0], [0, -0.04, 0], [0, 0.1, 0.005], [0, 0.26, 0.015], [0, 0.42, 0.01], [0, 0.51, 0], [0, 0.57, -0.005]], [[0.185, 0.135], [0.18, 0.13], [0.165, 0.118], [0.185, 0.128], [0.2, 0.125], [0.16, 0.1], [0.075, 0.07]], { sides: sides + 6, square: 2.5, front: [0, 0, 1], bump: wrinkle(0.014, id), detail: 0.042 * fine });
      for (const s of [-1, 1]) cloth.tube([[s * 0.13, 0.5, 0], [s * 0.2, 0.47, 0]], [[0.07, 0.07], [0.072, 0.072]], { sides });
      // เสื้อกั๊ก สายสะพาย เข็มขัด เป้หลัง
      leather.color = [0.42, 0.42, 0.4];
      leather.tube([[0, 0.08, 0.01], [0, 0.24, 0.018], [0, 0.4, 0.012]], [[0.18, 0.138], [0.196, 0.146], [0.19, 0.135]], { sides: sides + 6, square: 2.7, front: [0, 0, 1], cap: false });
      leather.tube([[0, -0.03, 0], [0, 0.015, 0]], [[0.188, 0.139], [0.186, 0.137]], { sides: sides + 6, square: 2.5, front: [0, 0, 1], cap: false });
      for (const x of [-0.11, 0, 0.11]) leather.box([x, 0.14, 0.155], [0.085, 0.13, 0.05]);
      for (const x of [-0.12, 0.12]) leather.box([x, 0.4, 0.115], [0.045, 0.24, 0.03]);
      leather.color = [0.5, 0.45, 0.38];
      leather.tube([[0, 0.02, -0.19], [0, 0.2, -0.205], [0, 0.4, -0.185]], [[0.13, 0.07], [0.145, 0.08], [0.12, 0.06]], { sides: 12, square: 3.4, front: [0, 0, 1] });
      metal.box([0, -0.008, 0.142], [0.05, 0.035, 0.012]);
    }), pelvis);
    const head = put(part(`head${tag}`, ({ cloth, leather, dark, skin }) => {
      skin.color = [0.62, 0.46, 0.38];
      skin.tube([[0, -0.07, -0.005], [0, 0.03, 0.005], [0, 0.1, 0.018], [0, 0.17, 0.012], [0, 0.22, 0]], [[0.055, 0.055], [0.062, 0.07], [0.076, 0.092], [0.079, 0.098], [0.055, 0.07]], { sides: sides + 2, front: [0, 0, 1] });
      // ผ้าปิดหน้าครึ่งล่าง แว่น และฮู้ด
      leather.color = [0.3, 0.3, 0.3];
      leather.tube([[0, 0.0, 0.012], [0, 0.055, 0.024], [0, 0.1, 0.026]], [[0.07, 0.078], [0.08, 0.096], [0.082, 0.094]], { sides: sides + 2, front: [0, 0, 1] });
      for (const s of [-1, 1]) dark.tube([[s * 0.032, 0.142, 0.095], [s * 0.033, 0.142, 0.108]], [[0.024, 0.019], [0.02, 0.016]], { sides: 10 });
      cloth.color = coat;
      cloth.tube([[0, -0.05, -0.03], [0, 0.05, -0.028], [0, 0.14, -0.024], [0, 0.21, -0.018], [0, 0.26, -0.01]], [[0.1, 0.1], [0.108, 0.108], [0.112, 0.114], [0.095, 0.105], [0.05, 0.06]], { sides: sides + 4, front: [0, 0, 1], bump: (a, r) => (Math.sin(r) > 0.55 && a > 0.1 && a < 0.24 ? -0.16 : 0) + wrinkle(0.01, id)(a, r), detail: 0.042 * fine });
    }), chest, [0, 0.54, 0]);

    const legs = [-1, 1].map((s) => {
      const thigh = put(part(`thigh${tag}`, ({ cloth, leather }) => {
        cloth.color = [coat[0] * 0.8, coat[1] * 0.76, coat[2] * 0.7];
        cloth.tube([[0, 0.04, 0], [0, -0.1, 0.006], [0, -0.28, 0.004], [0, -THIGH, 0]], [[0.095, 0.105], [0.092, 0.1], [0.075, 0.08], [0.064, 0.068]], { sides, front: [0, 0, 1], bump: wrinkle(0.016, 2), detail: 0.042 * fine });
        leather.color = [0.36, 0.35, 0.34];
        leather.tube([[0, -THIGH + 0.07, 0.02], [0, -THIGH, 0.026], [0, -THIGH - 0.05, 0.02]], [[0.058, 0.055], [0.066, 0.066], [0.056, 0.052]], { sides, front: [0, 0, 1] });
      }), pelvis, [s * 0.095, -0.02, 0]);
      const shin = put(part(`shin${tag}`, ({ cloth, leather }) => {
        cloth.color = [coat[0] * 0.8, coat[1] * 0.76, coat[2] * 0.7];
        cloth.tube([[0, 0, 0], [0, -0.13, -0.012], [0, -0.28, -0.004]], [[0.063, 0.066], [0.066, 0.072], [0.055, 0.058]], { sides, front: [0, 0, 1], bump: wrinkle(0.022, 4), detail: 0.042 * fine });
        leather.color = [0.34, 0.3, 0.27];
        leather.tube([[0, -0.2, -0.004], [0, -0.32, 0], [0, -0.38, 0.012]], [[0.062, 0.064], [0.054, 0.058], [0.052, 0.072]], { sides, front: [0, 0, 1] });
        leather.tube([[0, -0.392, -0.05], [0, -0.385, 0.04], [0, -0.395, 0.13], [0, -0.4, 0.17]], [[0.046, 0.04], [0.05, 0.046], [0.05, 0.034], [0.038, 0.024]], { sides, square: 2.6 });
        leather.color = [0.12, 0.12, 0.12];
        leather.box([0, -0.428, 0.055], [0.098, 0.025, 0.27]);
      }), thigh, [0, -THIGH, 0]);
      return { thigh, shin };
    });

    // แขนถือปืน หมุนตามทิศที่มอง
    const aim = joint(chest, [0, 0.47, 0.02]);
    const limb = (p: Pen, path: Vec[]) => {
      const mid = (a: Vec, b: Vec): Vec => a.map((v, i) => (v + b[i]) / 2) as Vec;
      const [shoulder, elbow, wrist] = path;
      p.cloth.color = coat;
      p.cloth.tube([shoulder, mid(shoulder, elbow), elbow, mid(elbow, wrist), wrist], [[0.066, 0.066], [0.06, 0.06], [0.054, 0.054], [0.05, 0.05], [0.038, 0.038]], { sides, bump: wrinkle(0.022, 1), detail: 0.042 * fine });
      p.leather.color = [0.4, 0.38, 0.36];
      const d = wrist.map((v, i) => v - elbow[i]) as Vec;
      const l = Math.hypot(...d);
      const out = (k: number): Vec => wrist.map((v, i) => v + (d[i] / l) * k) as Vec;
      p.leather.tube([out(-0.03), out(0.03), out(0.075), out(0.1)], [[0.041, 0.038], [0.043, 0.034], [0.042, 0.03], [0.03, 0.024]], { sides });
    };
    put(part(`armR${tag}`, (p) => limb(p, [[0.2, 0, 0], [0.25, -0.24, 0.12], [0.1, -0.085, 0.36]])), aim);
    const near = put(part(`armS${tag}`, (p) => limb(p, [[-0.2, 0, 0], [-0.19, -0.25, 0.18], [0.0, -0.1, 0.38]])), aim);
    const reach = put(part(`armL${tag}`, (p) => limb(p, [[-0.2, 0, 0], [-0.2, -0.22, 0.24], [0.02, -0.07, 0.56]])), aim);
    const hands = joint(aim, [0.055, -0.01, 0.44]);
    const guns = arsenal(hands);
    guns.guns.smg.root.position.z = 0.1;
    let phase = id;
    let low = 0;
    return {
      root,
      update(speed: number, dt: number, pitch: number, weapon: WeaponId, crouching: boolean) {
        phase += speed * dt * 2.3;
        low += ((crouching ? 1 : 0) - low) * (1 - Math.exp(-dt * 14));
        const swing = Math.min(0.62, speed * 0.17);
        const lean = low * 0.6 + Math.min(0.2, speed * 0.032);
        // ย่อ: พับเข่าและโน้มตัว แทนการบีบทั้งตัวให้เตี้ย
        const fold = low * 1.13;
        pelvis.position.y = HIP - low * 0.5 + Math.abs(Math.cos(phase)) * swing * 0.05 - swing * 0.03;
        pelvis.position.z = -low * 0.1;
        legs.forEach(({ thigh, shin }, i) => {
          const s = Math.sin(phase + i * Math.PI);
          const lift = Math.max(0, Math.cos(phase + i * Math.PI));
          thigh.rotation.x = -fold - s * swing * (1 - low * 0.4) - lift * swing * 0.35;
          shin.rotation.x = fold * 1.95 + lift * swing * 1.5 + swing * 0.12;
        });
        chest.rotation.x = lean;
        chest.rotation.y = Math.sin(phase) * swing * 0.12;
        head.rotation.x = pitch * 0.75 - lean;
        aim.rotation.x = pitch - lean;
        const long = weapon !== 'pistol';
        near.setEnabled(!long);
        reach.setEnabled(long);
        guns.show(weapon, false);
      },
    };
  }

  // ---------------------------------------------------------------- "ผู้ฟัง": สูง 2.4 ม. ผอม ไม่มีตา คอเอียง แขนยาวเกือบถึงพื้น
  function listener() {
    const root = joint(null, [0, 0, 0]);
    const bony = (deep: number, seed: number) => (a: number, r: number) => (Math.sin(a * 60 + r * 3 + seed) * 0.5 + Math.sin(a * 23 - r * 5 + seed)) * deep;
    const legs = [-1, 1].map((s) => {
      const hip = put(part('beast-thigh', ({ skin }) => {
        skin.color = [0.5, 0.49, 0.47];
        skin.tube([[0, 0.04, 0], [0, -0.15, 0.02], [0, -0.42, 0.035], [0, -0.55, 0.045], [0, -0.62, 0.03]], [[0.07, 0.075], [0.062, 0.068], [0.04, 0.045], [0.05, 0.054], [0.038, 0.042]], { sides, front: [0, 0, 1], bump: bony(0.05, 1), detail: 0.03 * fine });
      }), root, [s * 0.1, 1.14, 0]);
      const shin = put(part('beast-shin', ({ skin }) => {
        skin.color = [0.44, 0.42, 0.4];
        skin.tube([[0, 0, 0], [0, -0.16, -0.025], [0, -0.42, -0.01], [0, -0.5, 0.0]], [[0.042, 0.046], [0.045, 0.055], [0.026, 0.03], [0.032, 0.036]], { sides, front: [0, 0, 1], bump: bony(0.05, 3), detail: 0.042 * fine });
        skin.color = [0.3, 0.27, 0.25];
        skin.tube([[0, -0.49, -0.04], [0, -0.485, 0.05], [0, -0.505, 0.17]], [[0.032, 0.026], [0.04, 0.026], [0.03, 0.012]], { sides });
        for (let t = -1; t <= 1; t++) skin.tube([[t * 0.02, -0.505, 0.15], [t * 0.032, -0.498, 0.21], [t * 0.036, -0.515, 0.26]], [[0.011, 0.01], [0.009, 0.009], [0.004, 0.004]], { sides: 6 });
      }), hip, [0, -0.61, 0.03]);
      return { hip, shin };
    });
    const spine = joint(root, [0, 1.12, 0]);
    put(part('beast-trunk', ({ skin }) => {
      skin.color = [0.5, 0.49, 0.47];
      skin.tube([[0, -0.06, 0], [0, 0.04, 0], [0, 0.18, 0.01], [0, 0.34, 0.015], [0, 0.52, 0.0], [0, 0.68, -0.02], [0, 0.78, -0.03]], [[0.13, 0.085], [0.135, 0.08], [0.095, 0.06], [0.145, 0.1], [0.17, 0.12], [0.16, 0.1], [0.06, 0.055]], {
        sides: sides + 10, front: [0, 0, 1], detail: 0.016 * fine,
        // ซี่โครงนูนด้านหน้าและข้าง
        bump: (a, r) => (a > 0.28 && a < 0.72 ? Math.sin(a * 88 + Math.abs(Math.cos(r)) * 1.6) * 0.085 * (0.4 + Math.max(0, Math.sin(r))) : 0) + Math.sin(a * 30 + r * 4) * 0.012,
      });
      for (let i = 0; i < 9; i++) skin.tube([[0, 0.02 + i * 0.082, -0.075 - Math.sin(i / 2.6) * 0.045], [0, 0.05 + i * 0.082, -0.085 - Math.sin(i / 2.6) * 0.05]], [[0.018, 0.02], [0.014, 0.016]], { sides: 6 }); // กระดูกสันหลัง
      for (const s of [-1, 1]) {
        skin.tube([[s * 0.02, 0.7, 0.07], [s * 0.1, 0.735, 0.055], [s * 0.2, 0.73, -0.01]], [[0.014, 0.014], [0.016, 0.014], [0.03, 0.03]], { sides: 8 }); // ไหปลาร้า
        skin.tube([[s * 0.07, 0.62, -0.11], [s * 0.11, 0.5, -0.12]], [[0.045, 0.022], [0.02, 0.014]], { sides: 8 });
      }
    }), spine);
    const arms = [-1, 1].map((s) => {
      const shoulder = joint(spine, [s * 0.2, 0.73, -0.01]);
      put(part(`beast-arm${s}`, ({ skin, dark }) => {
        skin.color = [0.48, 0.47, 0.45];
        skin.tube([[0, 0, 0], [s * 0.025, -0.14, 0], [s * 0.055, -0.45, 0], [s * 0.075, -0.6, -0.01], [s * 0.078, -0.72, 0.02], [s * 0.085, -1.05, 0.09], [s * 0.085, -1.17, 0.11]], [[0.046, 0.048], [0.04, 0.044], [0.027, 0.03], [0.038, 0.04], [0.032, 0.036], [0.02, 0.022], [0.026, 0.018]], { sides, front: [0, 0, 1], bump: bony(0.05, s), detail: 0.042 * fine });
        skin.color = [0.34, 0.31, 0.29];
        skin.tube([[s * 0.085, -1.16, 0.108], [s * 0.086, -1.26, 0.125]], [[0.034, 0.017], [0.038, 0.016]], { sides });
        for (let f = -1.5; f <= 1.5; f++) {
          const x = s * 0.086 + f * 0.02;
          skin.tube([[x, -1.25, 0.125], [x + f * 0.007, -1.36, 0.15], [x + f * 0.01, -1.47, 0.14]], [[0.01, 0.01], [0.0095, 0.0095], [0.006, 0.006]], { sides: 6 });
          dark.tube([[x + f * 0.01, -1.465, 0.141], [x + f * 0.011, -1.52, 0.125]], [[0.006, 0.005], [0.002, 0.002]], { sides: 6 });
        }
      }), shoulder);
      return shoulder;
    });
    const neck = joint(spine, [0, 0.78, -0.02]);
    put(part('beast-neck', ({ skin }) => {
      skin.color = [0.46, 0.45, 0.43];
      skin.tube([[0, -0.04, 0], [0, 0.08, 0.005], [0, 0.22, 0.02]], [[0.055, 0.052], [0.036, 0.038], [0.042, 0.045]], { sides, front: [0, 0, 1], bump: (_, r) => Math.sin(r * 6) * 0.08 });
    }), neck);
    const head = joint(neck, [0, 0.2, 0]);
    put(part('beast-head', ({ skin, dark }) => {
      skin.color = [0.55, 0.53, 0.5];
      // ใบหน้าเรียบไม่มีตา เบ้าตายุบ ปากอ้ายาว
      skin.tube([[0, -0.05, 0.045], [0, 0.0, 0.035], [0, 0.07, 0.02], [0, 0.15, 0.01], [0, 0.23, 0], [0, 0.3, -0.015]], [[0.036, 0.035], [0.056, 0.062], [0.07, 0.09], [0.083, 0.105], [0.088, 0.108], [0.06, 0.075]], {
        sides: 24, front: [0, 0, 1], detail: 0.014 * fine,
        bump: (a, r) => {
          const front = Math.max(0, Math.sin(r));
          const socket = Math.exp(-(((a - 0.23) / 0.028) ** 2) - ((Math.abs(Math.cos(r)) - 0.42) / 0.2) ** 2);
          return front * (-0.22 * socket) + Math.sin(a * 50 + r * 3) * 0.008;
        },
      });
      dark.tube([[0, -0.035, 0.088], [0, 0.015, 0.105], [0, 0.06, 0.105]], [[0.017, 0.012], [0.027, 0.012], [0.017, 0.01]], { sides: 12, front: [0, 0, 1] });
      skin.color = [0.75, 0.7, 0.55];
      for (let i = -2; i <= 2; i++) for (const [y, dir] of [[0.052, -1], [-0.024, 1]]) skin.tube([[i * 0.0075, y, 0.114], [i * 0.0075, y + dir * 0.016, 0.116]], [[0.0032, 0.003], [0.0012, 0.0012]], { sides: 5 });
      // ใบหูใหญ่ผิดปกติ
      skin.color = [0.45, 0.4, 0.38];
      for (const s of [-1, 1]) {
        skin.tube([[s * 0.085, 0.05, 0.0], [s * 0.115, 0.13, -0.02], [s * 0.125, 0.23, -0.035], [s * 0.115, 0.31, -0.045]], [[0.014, 0.03], [0.014, 0.055], [0.012, 0.055], [0.006, 0.02]], { sides: 12, front: [0, 0, 1] });
        dark.tube([[s * 0.112, 0.11, -0.012], [s * 0.125, 0.19, -0.022]], [[0.01, 0.024], [0.008, 0.026]], { sides: 8, front: [0, 0, 1] });
      }
    }), head);
    let phase = 0;
    let time = 0;
    return {
      root,
      update(speed: number, dt: number, chasing: boolean) {
        time += dt;
        phase += speed * dt * 1.9;
        const swing = Math.min(0.7, speed * 0.16);
        legs.forEach(({ hip, shin }, i) => {
          const lift = Math.max(0, Math.cos(phase + i * Math.PI));
          hip.rotation.x = -Math.sin(phase + i * Math.PI) * swing - 0.1 - lift * swing * 0.3;
          shin.rotation.x = 0.16 + lift * swing * 1.3;
        });
        spine.rotation.x = chasing ? 0.42 : 0.16 + Math.sin(time * 1.3) * 0.03;
        arms.forEach((a, i) => (a.rotation.x = chasing ? -1.5 + Math.sin(time * 9 + i * 2) * 0.12 : -0.12 + Math.sin(phase + i * Math.PI) * 0.18));
        // หยุดนิ่งแล้วเอียงคอเงี่ยหูฟัง
        const tilt = speed < 0.2 ? 0.95 : 0.5;
        neck.rotation.z += (tilt - neck.rotation.z) * Math.min(1, dt * 5);
        neck.rotation.y = speed < 0.2 ? Math.sin(time * 2.2) * 0.5 : 0;
      },
    };
  }

  function item(kind: ItemKind): TransformNode {
    const root = joint(null, [0, 0, 0]);
    if (kind === 'rifle' || kind === 'smg') {
      const g = put(gun(kind, true), root, [0, 0.03, 0]);
      g.rotation.z = Math.PI / 2;
    } else if (kind === 'med') {
      put(part('medbox', ({ med }) => med.model(model('med'), [0, 0, 0], [0.75, 1.5, 0.75])), root);
    } else {
      // ของแต่งปืน: วางบนฝาลังเล็ก
      put(part('case', ({ crate }) => crate.model(model('crate'), [0, 0, 0], [0.4, 0.3, 0.45])), root);
      const top = put(kind === 'suppressor' ? silencer(true) : part(`mod-${kind}`, ({ metal }) => {
        if (kind === 'grip') metal.tube([[0, 0, -0.05], [0, 0.002, 0], [0, 0, 0.05]], [[0.016, 0.018], [0.013, 0.014], [0.017, 0.02]], { sides: 12 });
        else metal.plate([[-0.09, -0.012], [0.09, -0.02], [0.092, 0.014], [-0.088, 0.02]], 0.013, 0.003);
      }), root, [0, 0.125, 0]);
      top.rotation.y = Math.PI / 2.4;
    }
    return root;
  }

  return { person, listener, item, viewmodel, joint, /** ต้นแบบทั้งหมด ชื่อขึ้นต้น own- = ปืนและแขนมุมมองที่หนึ่ง */
    sources: () => [...drawn.values()].flat() };
}
