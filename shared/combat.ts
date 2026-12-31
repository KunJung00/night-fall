import { movement } from './config.ts';
import { bottomOf, topOf, type Box, type GameMap } from './map.ts';
import { sweep } from './space.ts';
import { kindOf, surfaceOf, surfaces, type Surface } from './surfaces.ts';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function lookDirection(yaw: number, pitch: number): Vec3 {
  return {
    x: Math.sin(yaw) * Math.cos(pitch),
    y: -Math.sin(pitch),
    z: Math.cos(yaw) * Math.cos(pitch),
  };
}

// ผลของ rayBox อยู่ในตัวแปรนี้แทนการคืน object เพราะถูกเรียกถี่มาก
let exitAt = 0;

/** ระยะที่เส้นเข้ากล่อง (Infinity = ไม่โดน) ระยะออกอยู่ใน exitAt */
function rayBox(o: Vec3, d: Vec3, b: Box): number {
  let enter = 0;
  let exit = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    const origin = axis === 0 ? o.x : axis === 1 ? o.y : o.z;
    const dir = axis === 0 ? d.x : axis === 1 ? d.y : d.z;
    const min = axis === 0 ? b.x - b.w / 2 : axis === 1 ? bottomOf(b) : b.z - b.d / 2;
    const max = axis === 0 ? b.x + b.w / 2 : axis === 1 ? topOf(b) : b.z + b.d / 2;
    if (Math.abs(dir) < 1e-9) {
      if (origin < min || origin > max) return Infinity;
      continue;
    }
    const a = (min - origin) / dir;
    const c = (max - origin) / dir;
    enter = Math.max(enter, Math.min(a, c));
    exit = Math.min(exit, Math.max(a, c));
    if (enter > exit) return Infinity;
  }
  exitAt = exit;
  return enter;
}

const groundDistance = (o: Vec3, d: Vec3) => (d.y < 0 ? -o.y / d.y : Infinity);

/** ระยะถึงกำแพงหรือพื้นที่ใกล้ที่สุด */
export function rayWorld(o: Vec3, d: Vec3, map: GameMap, max = Infinity): number {
  return sweep(map, o, d, Math.min(max, groundDistance(o, d)), (boxes, best) => {
    for (const b of boxes) best = Math.min(best, rayBox(o, d, b));
    return best;
  });
}

export interface BulletWall {
  distance: number;
  surface: Surface;
  normal: [number, number, number];
  energy: number; // 0..1 ที่เหลือหลังทะลุ
}

function normalOf(b: Box, x: number, y: number, z: number): [number, number, number] {
  const faces: [number, [number, number, number]][] = [
    [Math.abs(x - (b.x - b.w / 2)), [-1, 0, 0]], [Math.abs(x - (b.x + b.w / 2)), [1, 0, 0]],
    [Math.abs(z - (b.z - b.d / 2)), [0, 0, -1]], [Math.abs(z - (b.z + b.d / 2)), [0, 0, 1]],
    [Math.abs(y - bottomOf(b)), [0, -1, 0]], [Math.abs(y - topOf(b)), [0, 1, 0]],
  ];
  return faces.reduce((a, c) => (c[0] < a[0] ? c : a))[1];
}

/**
 * ทางกระสุน (hitscan): ทะลุของบางได้ตาม penetration ของปืน
 * เป็นเส้นต่อเนื่องจึงไม่มีทางข้ามกำแพงบางไปโดยไม่โดน
 */
export function traceBullet(o: Vec3, d: Vec3, range: number, power: number, map: GameMap): { end: number; walls: BulletWall[] } {
  const ground = groundDistance(o, d);
  const limit = Math.min(range, ground);
  const hits = new Map<Box, { enter: number; exit: number }>();
  sweep(map, o, d, limit, (boxes, max) => {
    for (const b of boxes) {
      if (hits.has(b)) continue;
      const enter = rayBox(o, d, b);
      if (enter <= max) hits.set(b, { enter, exit: exitAt });
    }
    return max;
  });
  const walls: BulletWall[] = [];
  let left = power;
  for (const [b, { enter, exit }] of [...hits].sort((a, c) => a[1].enter - c[1].enter)) {
    const surface = surfaceOf(b.kind);
    left -= (exit - enter) * surfaces[surface].resist;
    const normal = normalOf(b, o.x + d.x * enter, o.y + d.y * enter, o.z + d.z * enter);
    walls.push({ distance: enter, surface, normal, energy: Math.max(0, left / power) });
    if (left <= 0) return { end: enter, walls };
  }
  if (ground <= range) walls.push({ distance: ground, surface: 'dirt', normal: [0, 1, 0], energy: 0 });
  return { end: limit, walls };
}

/** จำนวนกำแพงที่บังเสียงระหว่างสองจุด (นับไม่เกิน 3) */
export function wallsBetween(from: Vec3, to: Vec3, map: GameMap): number {
  const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  if (length < 0.5) return 0;
  const d = { x: (to.x - from.x) / length, y: (to.y - from.y) / length, z: (to.z - from.z) / length };
  const found: Box[] = [];
  sweep(map, from, d, length, (boxes, max) => {
    for (const b of boxes) if (kindOf(b.kind).muffles && !found.includes(b) && rayBox(from, d, b) < max) found.push(b);
    return found.length >= 3 ? 0 : max;
  });
  return Math.min(3, found.length);
}

/** ร่างผู้เล่นเป็นทรงกระบอกตั้ง ความเสียหายเท่ากันทุกส่วน (SPEC 3.3) */
export function rayPlayer(o: Vec3, d: Vec3, feet: Vec3, crouching: boolean): number {
  return rayCylinder(o, d, feet, crouching ? movement.crouchHeight : movement.height);
}

export function rayCylinder(o: Vec3, d: Vec3, feet: Vec3, height: number): number {
  const ox = o.x - feet.x;
  const oz = o.z - feet.z;
  const a = d.x * d.x + d.z * d.z;
  const c = ox * ox + oz * oz - movement.radius * movement.radius;
  let enter = 0;
  let exit = Infinity;
  if (a < 1e-9) {
    if (c > 0) return Infinity;
  } else {
    const b = 2 * (ox * d.x + oz * d.z);
    const disc = b * b - 4 * a * c;
    if (disc < 0) return Infinity;
    enter = Math.max(0, (-b - Math.sqrt(disc)) / (2 * a));
    exit = (-b + Math.sqrt(disc)) / (2 * a);
  }
  // ตัดด้วยหัวและเท้า: ยิงจากชั้นบนลงมาโดนหัวต้องนับ
  if (Math.abs(d.y) < 1e-9) return o.y >= feet.y && o.y <= feet.y + height && enter <= exit ? enter : Infinity;
  const t1 = (feet.y - o.y) / d.y;
  const t2 = (feet.y + height - o.y) / d.y;
  enter = Math.max(enter, Math.min(t1, t2));
  exit = Math.min(exit, Math.max(t1, t2));
  return enter <= exit ? enter : Infinity;
}
