// ฉากนิ่งทั้งหมด: ท้องฟ้า พื้น ป่า บ้าน และที่กำบัง
// กติกา: รูปทรงที่เห็นต้องตรงกับกล่องชนใน map.json (คลาดได้ราว 10 ซม.) ส่วนที่เกินต้องอยู่เหนือหัวหรือเตี้ยกว่าหน้าแข้ง
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { bottomOf, map, topOf, type Box } from '@game/shared/map.ts';
import { model, texture } from './art.ts';
import { Shape, type Vec } from './shape.ts';

export interface LookOptions {
  tint?: Vec;
  /** ความวาว 0–1 */
  shine?: number;
  gloss?: number;
  bump?: number;
  /** ใบไม้: ตัดขอบตามแผ่นภาพและเห็นสองด้าน */
  cutout?: boolean;
}
export type Look = (name: string, art: string | null, o?: LookOptions) => StandardMaterial;

/** วัสดุทุกชิ้นสร้างที่นี่ จำนวนแสงจึงเท่ากันหมด */
export function createLook(scene: Scene, lights: number): Look {
  return (name, art, o = {}) => {
    const m = new StandardMaterial(name, scene);
    m.diffuseColor = new Color3(...(o.tint ?? [1, 1, 1]));
    const shine = o.shine ?? 0.08;
    m.specularColor = new Color3(shine, shine, shine);
    m.specularPower = o.gloss ?? 24;
    m.maxSimultaneousLights = lights;
    if (!art) return m;
    m.specularTexture = texture(scene, `${art}_s`);
    m.diffuseTexture = texture(scene, art);
    const relief = texture(scene, `${art}_n`);
    if (relief) {
      relief.level = o.bump ?? 1;
      m.bumpTexture = relief;
    }
    if (o.cutout) {
      m.diffuseTexture!.hasAlpha = true;
      m.useAlphaFromDiffuseTexture = true;
      m.transparencyMode = 1; // ตัดขอบ ไม่ไล่ความโปร่ง จึงไม่ต้องเรียงลำดับวาด
      m.alphaCutOff = 0.35;
      m.backFaceCulling = false;
    }
    return m;
  };
}

/** สุ่มแบบคงที่: ทุกเครื่องเห็นต้นไม้และหญ้าเหมือนกัน */
function dice(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
const hash = (x: number, z: number) => {
  const v = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
/** คลื่นสุ่มนุ่ม 0–1 */
function noise(x: number, z: number) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const u = ease(x - xi);
  const v = ease(z - zi);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(mix(hash(xi, zi), hash(xi + 1, zi), u), mix(hash(xi, zi + 1), hash(xi + 1, zi + 1), u), v);
}

const HOUSE = { x: 8.2, z: 6.2 };
const CHUNK = 30;
export const MOON: Vec = [-0.5, 0.62, 0.6]; // ทิศที่ดวงจันทร์อยู่

function paintSky(scene: Scene, night: Color3, high: boolean) {
  const w = high ? 2048 : 1024;
  const h = w / 2;
  const sheet = new DynamicTexture('sky', { width: w, height: h }, scene, true);
  const c = sheet.getContext() as CanvasRenderingContext2D;
  const rnd = dice(9);
  const rgb = (k: Vec) => `rgb(${k.map((v) => Math.round(v * 255)).join()})`;
  const base: Vec = [night.r, night.g, night.b];
  // แถวกลางภาพคือขอบฟ้า สีเดียวกับหมอก คนที่ไกลเกินหมอกจึงไม่ตัดกับฟ้า
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, rgb([0.05, 0.07, 0.125]));
  g.addColorStop(0.3, rgb([0.09, 0.125, 0.2]));
  g.addColorStop(0.45, rgb([0.125, 0.165, 0.245]));
  g.addColorStop(0.485, rgb(base));
  g.addColorStop(1, rgb(base));
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) {
    const y = rnd() ** 1.2 * h * 0.44;
    c.fillStyle = `rgba(205,218,255,${0.1 + rnd() ** 4 * 0.8})`;
    const s = (0.5 + rnd() ** 6 * 1.4) * (w / 2048);
    c.fillRect(rnd() * w, y, s, s);
  }
  const mx = w * ((Math.atan2(-MOON[2], MOON[0]) / (2 * Math.PI) + 1) % 1);
  const my = h * (0.5 - Math.asin(MOON[1] / Math.hypot(...MOON)) / Math.PI);
  const r = w * 0.0085;
  const halo = c.createRadialGradient(mx, my, r * 0.8, mx, my, r * 13);
  halo.addColorStop(0, 'rgba(150,175,225,.38)');
  halo.addColorStop(0.25, 'rgba(110,135,190,.12)');
  halo.addColorStop(1, 'rgba(80,100,150,0)');
  c.fillStyle = halo;
  c.fillRect(mx - r * 13, my - r * 13, r * 26, r * 26);
  c.fillStyle = '#dfe6f2';
  c.beginPath();
  c.ellipse(mx, my, r * 1.27, r, 0, 0, Math.PI * 2); // ชดเชยลายที่ถูกบีบเมื่อสูงจากขอบฟ้า
  c.fill();
  for (let i = 0; i < 14; i++) {
    const a = rnd() * 6.28;
    const d = rnd() * r * 0.7;
    const s = r * (0.1 + rnd() * 0.22);
    c.fillStyle = 'rgba(120,132,155,.35)';
    c.beginPath();
    c.arc(mx + Math.cos(a) * d, my + Math.sin(a) * d, s, 0, Math.PI * 2);
    c.fill();
  }
  // เมฆบางลอยผ่านดวงจันทร์
  for (let i = 0; i < 260; i++) {
    const y = h * (0.12 + rnd() * 0.3);
    const x = rnd() * w;
    const s = w * (0.02 + rnd() * 0.06);
    if (noise((x / w) * 14, (y / h) * 26) < 0.5) continue;
    const blob = c.createRadialGradient(0, 0, 0, 0, 0, s);
    blob.addColorStop(0, 'rgba(78,96,135,.16)');
    blob.addColorStop(1, 'rgba(78,96,135,0)');
    c.setTransform(1, 0, 0, 0.28, x, y);
    c.fillStyle = blob;
    c.fillRect(-s, -s, s * 2, s * 2);
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  // แนวยอดไม้ไกล ๆ บังขอบฟ้า
  c.fillStyle = rgb(base);
  for (let x = 0; x < w; x += w / 420) {
    const tall = h * (0.03 + 0.035 * noise((x / w) * 40, 3) + 0.02 * rnd());
    c.beginPath();
    c.moveTo(x - w / 260, h * 0.5);
    c.lineTo(x, h * 0.5 - tall);
    c.lineTo(x + w / 260, h * 0.5);
    c.fill();
  }
  sheet.update(false); // ลายของทรงกลมเริ่มจากยอดฟ้า
  const m = new StandardMaterial('sky', scene);
  m.emissiveTexture = sheet;
  m.disableLighting = true;
  m.fogEnabled = false;
  m.backFaceCulling = false;
  const dome = CreateSphere('sky', { diameter: 400, segments: 24 }, scene);
  dome.material = m;
  dome.infiniteDistance = true;
  dome.isPickable = false;
  dome.freezeNormals();
}

export function createScenery(scene: Scene, look: Look, night: Color3, high: boolean) {
  const solid: Mesh[] = []; // บังแสงและทอดเงา
  const bushes: Mesh[] = []; // รับเงาอย่างเดียว
  const low = map.boxes.filter((b) => bottomOf(b) < 0.1);
  paintSky(scene, night, high);

  // ---- พื้นดิน: มืดลงตรงซอกติดกำแพง และมีหย่อมสีต่างกันไม่ให้เห็นลายซ้ำ
  const soil = look('ground', 'ground', { tint: [0.95, 0.95, 0.95], shine: 0.05, gloss: 12, bump: 1.1 });
  const ground = CreateGround('ground', { width: map.size, height: map.size, subdivisions: high ? 120 : 60, updatable: true }, scene);
  const at = ground.getVerticesData('position')!;
  const uv: number[] = [];
  const tint: number[] = [];
  for (let i = 0; i < at.length; i += 3) {
    const x = at[i];
    const z = at[i + 2];
    uv.push(x / 3.2, z / 3.2);
    let near = 1;
    for (const b of low) {
      const d = Math.hypot(Math.max(0, Math.abs(x - b.x) - b.w / 2), Math.max(0, Math.abs(z - b.z) - b.d / 2));
      if (d < 1.1) near = Math.min(near, 0.5 + (d / 1.1) * 0.5);
    }
    const patch = noise(x / 7 + 40, z / 7 + 40) * 0.65 + noise(x / 2.3, z / 2.3) * 0.35;
    const k = near * (0.62 + patch * 0.6);
    tint.push(k * (1.04 - patch * 0.08), k, k * (0.92 + patch * 0.08), 1);
  }
  ground.setVerticesData('uv', uv);
  ground.setVerticesData('color', tint);
  ground.material = soil;
  ground.isPickable = false;

  // ---- สิ่งปลูกสร้าง: หนึ่ง mesh ต่อวัสดุ
  const shapes = {
    plaster: new Shape(), inner: new Shape(), shed: new Shape(), floor: new Shape(), planks: new Shape(), roof: new Shape(),
    stone: new Shape(), rock: new Shape(), bark: new Shape(), car: new Shape(), crate: new Shape(),
  };
  const tiles: Partial<Record<keyof typeof shapes, number>> = { plaster: 2.6, inner: 2.4, shed: 2, floor: 2.2, planks: 1.6, roof: 1.8, stone: 2, rock: 1.6, bark: 1.1 };
  for (const [name, t] of Object.entries(tiles)) shapes[name as keyof typeof shapes].tile = t;
  const grounded = (b: Box) => (bottomOf(b) < 0.1 ? 0.45 : 0.8);

  const build: Record<string, (b: Box, at: Vec, size: Vec) => void> = {
    house(b, at, size) {
      const inside = (n: Vec) => Math.abs(b.x + (n[0] * b.w) / 2 + n[0] * 0.05) < 7.85 && Math.abs(b.z + (n[2] * b.d) / 2 + n[2] * 0.05) < 5.85;
      shapes.plaster.box(at, size, { foot: grounded(b), faces: (n) => !inside(n) });
      shapes.inner.box(at, size, { foot: grounded(b), faces: inside });
      // ขอบไม้: ธรณีหน้าต่างและคานเหนือช่อง
      const flat: Vec = [b.w > b.d ? b.w + 0.1 : b.w + 0.08, 0.05, b.w > b.d ? b.d + 0.08 : b.d + 0.1];
      shapes.planks.color = [0.62, 0.56, 0.5];
      if (b.h === 0.9 && (bottomOf(b) === 0 || bottomOf(b) === 3)) shapes.planks.box([b.x, topOf(b) - 0.02, b.z], flat, { along: b.w > b.d ? 'x' : 'z' });
      if (b.h < 1 && bottomOf(b) > 0 && bottomOf(b) !== 3) shapes.planks.box([b.x, bottomOf(b) + 0.06, b.z], [flat[0], 0.13, flat[2]], { along: b.w > b.d ? 'x' : 'z' });
    },
    shed: (b, at, size) => shapes.shed.box(at, size, { foot: 0.45 }),
    fence(b, at, size) {
      shapes.planks.color = [0.8, 0.76, 0.72];
      shapes.planks.box(at, size, { foot: 0.4 });
      const long = Math.max(b.w, b.d);
      for (let d = -long / 2 + 2; d < long / 2; d += 4) {
        const post: Vec = b.w > b.d ? [b.x + d, b.h / 2 + 0.06, b.z] : [b.x, b.h / 2 + 0.06, b.z + d];
        shapes.planks.box(post, b.w > b.d ? [0.18, b.h + 0.12, b.d + 0.12] : [b.w + 0.12, b.h + 0.12, 0.18], { foot: 0.4 });
      }
    },
    floor(b, at, size) {
      shapes.floor.color = [0.85, 0.82, 0.8];
      shapes.floor.box(at, size, { faces: (n) => n[1] > 0 });
      shapes.planks.color = [0.6, 0.55, 0.5];
      shapes.planks.box(at, size, { faces: (n) => n[1] <= 0 });
    },
    stair(b, at, size) {
      shapes.planks.color = [0.85, 0.74, 0.62];
      shapes.planks.box(at, size, { along: b.w > b.d ? 'x' : 'z', foot: 0.6 });
    },
    rail(b, at, size) {
      shapes.planks.color = [0.72, 0.62, 0.52];
      shapes.planks.box(at, size);
    },
    wall: (b, at, size) => shapes.stone.box(at, size, { foot: 0.5 }),
    crate(b) {
      // กองลังเติมเต็มกล่องชนพอดี
      const g = model('crate');
      const wide = b.w >= b.d;
      const [l, d] = wide ? [b.w, b.d] : [b.d, b.w];
      const [nl, nh, nd] = [Math.max(1, Math.round(l / 1.1)), Math.max(1, Math.round(b.h / 0.42)), Math.max(1, Math.round(d / 0.55))];
      const cell: Vec = [l / nl, b.h / nh, d / nd];
      const scale: Vec = [cell[0] / 0.825, cell[1] / 0.349, cell[2] / 0.41];
      for (let i = 0; i < nl * nh * nd; i++) {
        const a = (i % nl) - (nl - 1) / 2;
        const y = Math.floor(i / nl) % nh;
        const c = Math.floor(i / (nl * nh)) - (nd - 1) / 2;
        const k = 0.75 + hash(b.x + i, b.z) * 0.35;
        shapes.crate.color = [k, k, k];
        const [ox, oz] = wide ? [a * cell[0], c * cell[2]] : [c * cell[2], a * cell[0]];
        shapes.crate.model(g, [b.x + ox, bottomOf(b) + y * cell[1] + 0.008 * scale[1], b.z + oz], scale, wide ? 0 : Math.PI / 2);
      }
    },
    log(b) {
      const [l, d] = [Math.max(b.w, b.d), Math.min(b.w, b.d)];
      const point = (t: number): Vec => (b.w > b.d ? [b.x + t * l, b.h / 2, b.z] : [b.x, b.h / 2, b.z + t * l]);
      shapes.bark.color = [0.8, 0.78, 0.74];
      shapes.bark.tube([-0.47, -0.3, 0, 0.3, 0.47].map(point), [0.96, 1, 0.98, 1, 0.95].map((k) => [(d / 2) * k, (b.h / 2) * k]), {
        sides: 14, square: 2.8, detail: 0.15, bump: (a, r) => (noise(a * 3 + b.x, r * 3) - 0.6) * 0.09,
      });
    },
    rock(b) {
      const rows = [[0, 1], [0.35, 1], [0.7, 0.98], [0.88, 0.92], [0.97, 0.74], [1, 0.4], [1, 0.01]];
      shapes.rock.tube(rows.map(([y]): Vec => [b.x, y * b.h, b.z]), rows.map(([, k]) => [(b.w / 2) * k, (b.d / 2) * k]), {
        sides: 16, square: 4, cap: false, bump: (a, r) => (noise(a * 2.4 + b.x, r * 2.2 + b.z) - 0.75) * 0.16,
      });
    },
    car(b) {
      if (bottomOf(b) > 0) return; // หลังคารถรวมอยู่ในโมเดลแล้ว
      const k = 0.85 + hash(b.x, b.z) * 0.3;
      shapes.car.color = [k, k, k];
      const long = b.d > b.w;
      shapes.car.model(model('car'), [b.x, 0, b.z], [1.8 / 1.78, 1.45 / 1.4, 4.2 / 4.38], long ? 0 : Math.PI / 2);
    },
  };
  for (const b of map.boxes) build[b.kind]?.(b, [b.x, bottomOf(b) + b.h / 2, b.z], [b.w, b.h, b.d]);

  // ---- หลังคาจั่ว มีหน้าจั่วปิดสองข้าง
  const roof = (x: number, z: number, w: number, d: number, y: number, rise: number, gable: number) => {
    const s = shapes.roof;
    const slope = Math.hypot(d / 2, rise);
    for (const side of [-1, 1]) {
      for (const under of [0, 0.12]) {
        const corners: Vec[] = [[x - w / 2, y - under, z + (side * d) / 2], [x + w / 2, y - under, z + (side * d) / 2], [x + w / 2, y + rise - under, z], [x - w / 2, y + rise - under, z]];
        s.color = under ? [0.35, 0.33, 0.32] : [1, 1, 1];
        const tilt = Math.hypot(rise, d / 2);
        const n: Vec = [0, d / 2 / tilt, (side * rise) / tilt];
        s.quad(corners, [[-w / 2 / s.tile, 0], [w / 2 / s.tile, 0], [w / 2 / s.tile, slope / s.tile], [-w / 2 / s.tile, slope / s.tile]], under ? [0, -n[1], -n[2]] : n);
      }
      shapes.planks.color = [0.55, 0.5, 0.46];
      shapes.planks.quad(
        [[x - w / 2, y - 0.16, z + (side * d) / 2], [x + w / 2, y - 0.16, z + (side * d) / 2], [x + w / 2, y + 0.02, z + (side * d) / 2 + side * 0.01], [x - w / 2, y + 0.02, z + (side * d) / 2 + side * 0.01]],
        [[0, 0], [0, w / 1.6], [0.1, w / 1.6], [0.1, 0]], [0, 0, side],
      );
      const gx = x + side * gable;
      const cut = shapes.shed;
      cut.color = [0.8, 0.78, 0.76];
      for (const facing of [-1, 1]) {
        cut.quad([[gx, y - 0.1, z - d / 2 + 0.1], [gx, y - 0.1, z + d / 2 - 0.1], [gx, y + rise - 0.08, z], [gx, y + rise - 0.08, z]], [[-d / 4, 0], [d / 4, 0], [0, rise / 2], [0, rise / 2]], [facing, 0, 0]);
      }
      cut.color = [1, 1, 1];
    }
  };
  roof(0, 0, 17.4, 13.4, 5.68, 2.7, 8.1);
  for (const b of map.boxes) if (b.kind === 'shed' && b.w > b.d) roof(b.x, b.z - 2.5, 6.7, 5.9, 2.62, 0.85, 3.1);
  shapes.stone.box([5.2, 7.3, 1.6], [0.9, 3.4, 0.9]); // ปล่องไฟ

  const looks: Record<keyof typeof shapes, LookOptions> = {
    plaster: { tint: [0.82, 0.8, 0.77], shine: 0.04 },
    inner: { tint: [0.85, 0.82, 0.78], shine: 0.05 },
    shed: { tint: [1.25, 1.2, 1.12], shine: 0.06 },
    floor: { shine: 0.16, gloss: 40 },
    planks: { tint: [1.25, 1.2, 1.12], shine: 0.06 },
    roof: { tint: [1.1, 1.05, 1], shine: 0.1 },
    stone: { tint: [0.72, 0.72, 0.7], shine: 0.05 },
    rock: { tint: [0.8, 0.8, 0.78], shine: 0.08 },
    bark: { tint: [0.95, 0.92, 0.88], shine: 0.03 },
    car: { tint: [1.2, 1.2, 1.2], shine: 0.22, gloss: 30 },
    crate: { tint: [0.95, 0.9, 0.85], shine: 0.1 },
  };
  const bark = look('trunk', 'bark', { tint: [0.95, 0.92, 0.88], shine: 0.03, bump: 1.3 });
  const needles = look('needles', 'bough', { tint: [0.8, 0.9, 0.78], shine: 0.02, cutout: true });
  const blades = look('grass', 'grass', { tint: [0.72, 0.74, 0.62], shine: 0, cutout: true });
  const fronds = look('fern', 'fern', { tint: [0.55, 0.62, 0.45], shine: 0.04, cutout: true });
  for (const [name, shape] of Object.entries(shapes)) {
    if (!shape.empty) solid.push(shape.mesh(name, look(name, name, looks[name as keyof typeof shapes]), scene));
  }

  // ---- ป่า: แบ่งเป็นช่อง 30 ม. เพื่อข้ามช่องที่อยู่นอกจอ
  const cells = new Map<string, { trunk: Shape; leaf: Shape; grass: Shape; fern: Shape }>();
  const cell = (x: number, z: number) => {
    const key = `${Math.floor((x + map.size / 2) / CHUNK)},${Math.floor((z + map.size / 2) / CHUNK)}`;
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { trunk: new Shape(), leaf: new Shape(), grass: new Shape(), fern: new Shape() }));
    return c;
  };
  const rnd = dice(4242);
  for (const b of map.boxes) {
    if (b.kind !== 'tree') continue;
    const { trunk, leaf } = cell(b.x, b.z);
    const tall = 9 + rnd() * 3.5;
    const [lx, lz] = [(rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.5];
    const lean = (y: number): Vec => [b.x + lx * Math.max(0, y - 2) * 0.16, y, b.z + lz * Math.max(0, y - 2) * 0.16];
    trunk.tile = 1.1;
    const shade = 0.75 + rnd() * 0.3;
    trunk.color = [shade, shade, shade];
    const half = b.w / 2;
    const seed = b.x * 3.1 + b.z;
    trunk.tube([-0.05, 0.12, 0.45, 1.2, 2.6, 4.4, 7, tall].map(lean), [1.12, 1.05, 1, 0.95, 0.88, 0.7, 0.42, 0.06].map((k) => [half * k, half * k]), {
      sides: high ? 12 : 8, square: 2.3, cap: false, shade: [0.35, 0.55, 0.9, 1, 1, 0.8, 0.6, 0.6], bump: (a, r) => (noise(a * 1.4 + seed, r * 2.5) - 0.5) * 0.1,
    });
    const from = 2.75 + rnd() * 0.5;
    const step = high ? 0.5 : 0.8;
    for (let y = from, ring = 0; y < tall - 0.2; y += step * (1 - 0.35 * ((y - from) / (tall - from))), ring++) {
      const up = (y - from) / (tall - from);
      const reach = (2.15 - 1.75 * up) * (0.85 + rnd() * 0.25);
      const count = high ? 6 : 5;
      for (let k = 0; k < count; k++) {
        const a = ring * 0.9 + (k / count) * Math.PI * 2 + rnd() * 0.5;
        const dir: Vec = [Math.cos(a), 0, Math.sin(a)];
        const o = lean(y + rnd() * 0.25);
        if (Math.abs(o[0] + dir[0] * reach) < HOUSE.x + 0.4 && Math.abs(o[2] + dir[2] * reach) < HOUSE.z + 0.6 && y < 8.6) continue;
        const side: Vec = [-dir[2], (rnd() - 0.5) * 0.5, dir[0]];
        const w = reach * 0.3;
        const rise = 0.12 - 0.02 * reach + up * 0.4;
        const mid: Vec = [o[0] + dir[0] * reach * 0.5, o[1] + rise * reach * 0.4, o[2] + dir[2] * reach * 0.5];
        const tip: Vec = [o[0] + dir[0] * reach, Math.max(2.25, o[1] - 0.16 * reach * (1 - up)), o[2] + dir[2] * reach];
        const span = (p: Vec, s: number): Vec => [p[0] + side[0] * w * s, p[1] + side[1] * w * s, p[2] + side[2] * w * s];
        const tone = 0.75 + rnd() * 0.45;
        leaf.color = [tone, tone, tone];
        const n: Vec = [dir[0] * 0.55, 0.8, dir[2] * 0.55];
        leaf.quad([span(o, -1), span(o, 1), span(mid, 1), span(mid, -1)], [[0, 0], [1, 0], [1, 0.5], [0, 0.5]], n, [0.3, 0.3, 0.8, 0.8]);
        leaf.quad([span(mid, -1), span(mid, 1), span(tip, 1), span(tip, -1)], [[0, 0.5], [1, 0.5], [1, 1], [0, 1]], n, [0.8, 0.8, 1.15, 1.15]);
      }
    }
  }

  // ---- หญ้าและเฟิน: เตี้ยกว่าหน้าแข้ง ไม่บังคนหมอบ
  const zones = [...(map.indoor ?? []), ...low];
  const free = (x: number, z: number, gap: number) =>
    Math.abs(x) < 59 && Math.abs(z) < 59 && !zones.some((b) => Math.abs(x - b.x) < b.w / 2 + gap && Math.abs(z - b.z) < b.d / 2 + gap);
  const tufts = high ? 15000 : 4000;
  for (let i = 0; i < tufts; i++) {
    const x = (rnd() - 0.5) * 118;
    const z = (rnd() - 0.5) * 118;
    const thick = noise(x / 5 + 9, z / 5 + 9);
    const [turn, tone, kind] = [rnd() * Math.PI, 0.55 + rnd() * 0.5, Math.floor(rnd() * 4)];
    if (thick < 0.42 || !free(x, z, 0.12)) continue;
    const { grass } = cell(x, z);
    const s = (0.16 + thick * 0.2) * (0.8 + rnd() * 0.4);
    grass.color = [tone, tone, tone];
    const u = (kind % 2) / 2;
    const v = kind < 2 ? 0.5 : 0;
    for (const spin of [0, 1.7]) {
      const dx = Math.cos(turn + spin) * s * 1.15;
      const dz = Math.sin(turn + spin) * s * 1.15;
      grass.quad([[x - dx, -0.02, z - dz], [x + dx, -0.02, z + dz], [x + dx, s, z + dz], [x - dx, s, z - dz]], [[u + 0.01, v + 0.01], [u + 0.49, v + 0.01], [u + 0.49, v + 0.49], [u + 0.01, v + 0.49]], [0, 1, 0], [0.45, 0.45, 1.1, 1.1]);
    }
  }
  for (let i = 0; high && i < 70; i++) {
    const x = (rnd() - 0.5) * 116;
    const z = (rnd() - 0.5) * 116;
    const [s, yaw, tone] = [0.8 + rnd() * 0.45, rnd() * 6.28, 0.7 + rnd() * 0.5];
    if (!free(x, z, 0.4)) continue;
    const { fern } = cell(x, z);
    fern.color = [tone, tone, tone];
    fern.model(model(i % 4 ? 'fernA' : 'fernB'), [x, 0, z], [s, s, s], yaw);
  }

  for (const [key, c] of cells) {
    if (!c.trunk.empty) solid.push(c.trunk.mesh(`trunk${key}`, bark, scene), c.leaf.mesh(`leaf${key}`, needles, scene));
    if (!c.grass.empty) bushes.push(c.grass.mesh(`grass${key}`, blades, scene));
    if (!c.fern.empty) bushes.push(c.fern.mesh(`fern${key}`, fronds, scene));
  }
  for (const m of [ground, ...solid, ...bushes]) {
    m.freezeWorldMatrix();
    m.doNotSyncBoundingInfo = true;
    m.receiveShadows = true;
  }
  return { solid };
}
