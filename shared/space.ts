// ดัชนีกล่องเป็นตาราง: การชนและการยิงดูเฉพาะกล่องใกล้ ๆ แทนที่จะไล่ทั้งแมป
import type { Box, GameMap } from './map.ts';

const CELL = 4;
const MARGIN = 0.5; // ต้องไม่น้อยกว่ารัศมีผู้เล่นและระยะเผื่อของเส้นทาง

interface Index {
  n: number;
  half: number;
  cells: Box[][];
}
const built = new WeakMap<GameMap, Index>();

function indexOf(map: GameMap): Index {
  let index = built.get(map);
  if (index) return index;
  const n = Math.ceil(map.size / CELL);
  const half = map.size / 2;
  index = { n, half, cells: Array.from({ length: n * n }, () => []) };
  const clamp = (v: number) => Math.max(0, Math.min(n - 1, Math.floor((v + half) / CELL)));
  for (const b of map.boxes) {
    for (let cz = clamp(b.z - b.d / 2 - MARGIN); cz <= clamp(b.z + b.d / 2 + MARGIN); cz++)
      for (let cx = clamp(b.x - b.w / 2 - MARGIN); cx <= clamp(b.x + b.w / 2 + MARGIN); cx++) index.cells[cz * n + cx].push(b);
  }
  built.set(map, index);
  return index;
}

/** กล่องที่อาจแตะจุดนี้ภายในระยะ MARGIN */
export function near(map: GameMap, x: number, z: number): readonly Box[] {
  const { n, half, cells } = indexOf(map);
  const cx = Math.max(0, Math.min(n - 1, Math.floor((x + half) / CELL)));
  const cz = Math.max(0, Math.min(n - 1, Math.floor((z + half) / CELL)));
  return cells[cz * n + cx];
}

/**
 * เดินตามเส้นทีละช่อง visit คืนระยะไกลสุดที่ยังสนใจ จึงหยุดได้ทันทีที่เจอของใกล้กว่า
 * กล่องหนึ่งใบอาจถูกส่งซ้ำจากหลายช่อง
 */
export function sweep(
  map: GameMap,
  o: { x: number; z: number },
  d: { x: number; z: number },
  max: number,
  visit: (boxes: readonly Box[], max: number) => number,
): number {
  const { n, half, cells } = indexOf(map);
  let cx = Math.floor((o.x + half) / CELL);
  let cz = Math.floor((o.z + half) / CELL);
  const sx = d.x > 0 ? 1 : -1;
  const sz = d.z > 0 ? 1 : -1;
  const stepX = Math.abs(d.x) < 1e-9 ? Infinity : CELL / Math.abs(d.x);
  const stepZ = Math.abs(d.z) < 1e-9 ? Infinity : CELL / Math.abs(d.z);
  let nextX = stepX === Infinity ? Infinity : ((cx + (sx > 0 ? 1 : 0)) * CELL - half - o.x) / d.x;
  let nextZ = stepZ === Infinity ? Infinity : ((cz + (sz > 0 ? 1 : 0)) * CELL - half - o.z) / d.z;
  while (cx >= 0 && cz >= 0 && cx < n && cz < n) {
    max = visit(cells[cz * n + cx], max);
    const at = Math.min(nextX, nextZ);
    if (at > max || at === Infinity) break;
    if (nextX < nextZ) {
      cx += sx;
      nextX += stepX;
    } else {
      cz += sz;
      nextZ += stepZ;
    }
  }
  return max;
}
