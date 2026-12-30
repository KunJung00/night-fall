import { movement } from './config.ts';
import type { Box, GameMap } from './map.ts';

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

function rayBox(o: Vec3, d: Vec3, b: Box): number {
  let near = 0;
  let far = Infinity;
  const slabs: [number, number, number, number][] = [
    [o.x, d.x, b.x - b.w / 2, b.x + b.w / 2],
    [o.y, d.y, 0, b.h],
    [o.z, d.z, b.z - b.d / 2, b.z + b.d / 2],
  ];
  for (const [origin, dir, min, max] of slabs) {
    if (Math.abs(dir) < 1e-9) {
      if (origin < min || origin > max) return Infinity;
      continue;
    }
    const a = (min - origin) / dir;
    const c = (max - origin) / dir;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
  }
  return near <= far ? near : Infinity;
}

/** ระยะถึงกำแพงหรือพื้นที่ใกล้ที่สุด */
export function rayWorld(o: Vec3, d: Vec3, map: GameMap): number {
  let best = d.y < 0 ? -o.y / d.y : Infinity;
  for (const b of map.boxes) best = Math.min(best, rayBox(o, d, b));
  return best;
}

/** ร่างผู้เล่นเป็นทรงกระบอกตั้ง ความเสียหายเท่ากันทุกส่วน (SPEC 3.3) */
export function rayPlayer(o: Vec3, d: Vec3, feet: Vec3, crouching: boolean): number {
  return rayCylinder(o, d, feet, crouching ? movement.crouchHeight : movement.height);
}

export function rayCylinder(o: Vec3, d: Vec3, feet: Vec3, height: number): number {
  const ox = o.x - feet.x;
  const oz = o.z - feet.z;
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-9) return Infinity;
  const b = 2 * (ox * d.x + oz * d.z);
  const c = ox * ox + oz * oz - movement.radius * movement.radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return Infinity;
  const t = Math.max(0, (-b - Math.sqrt(disc)) / (2 * a));
  if ((-b + Math.sqrt(disc)) / (2 * a) < 0) return Infinity;
  const y = o.y + d.y * t;
  return y >= feet.y && y <= feet.y + height ? t : Infinity;
}
