// navmesh ของบอท สร้างด้วย Recast และหาเส้นทางด้วย Detour (https://github.com/recastnavigation/recastnavigation ผ่าน WASM)
import { floodFillPruneNavMesh, init, NavMeshQuery } from '@recast-navigation/core';
import { generateSoloNavMesh } from '@recast-navigation/generators';
import createRecast from '@recast-navigation/wasm/wasm';
import { movement } from '@game/shared/config.ts';
import { bottomOf, map as defaultMap, topOf, type GameMap, type Point } from '@game/shared/map.ts';

export type Spot = Required<Point>;

const CELL = 0.2;
const CELL_HEIGHT = 0.05;
const BODY = 0.4; // กว้างกว่าตัวจริงเล็กน้อย เผื่อเดินเฉียดมุม
const SEARCH = { x: 3, y: 1.5, z: 3 };

/** Workers คอมไพล์ WASM ตอนรันไม่ได้ จึงต้องรับโมดูลที่คอมไพล์ไว้แล้วจาก worker.ts ส่วนเทสต์ไม่ต้องส่ง */
export async function loadRecast(wasm?: WebAssembly.Module): Promise<void> {
  if (!wasm) return init();
  const instantiateWasm = (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void) => {
    done(new WebAssembly.Instance(wasm, imports), wasm);
    return {};
  };
  await init((() => createRecast({ instantiateWasm })) as typeof createRecast);
}

/** พื้นและกล่องทุกใบเป็นสามเหลี่ยม หันหน้าออกนอกกล่อง */
function geometry(map: GameMap): { positions: number[]; indices: number[] } {
  const half = map.size / 2;
  const positions = [-half, 0, -half, half, 0, -half, half, 0, half, -half, 0, half];
  const indices = [0, 2, 1, 0, 3, 2];
  const faces = [[4, 7, 6, 5], [0, 1, 2, 3], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]];
  for (const b of map.boxes) {
    const first = positions.length / 3;
    for (const y of [bottomOf(b), topOf(b)])
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) positions.push(b.x + (sx * b.w) / 2, y, b.z + (sz * b.d) / 2);
    for (const [p, q, r, s] of faces) indices.push(first + p, first + q, first + r, first + p, first + r, first + s);
  }
  return { positions, indices };
}

/** เรียกได้หลัง loadRecast เสร็จ */
export class NavMesh {
  private readonly query: NavMeshQuery;

  constructor(map: GameMap) {
    const { positions, indices } = geometry(map);
    const result = generateSoloNavMesh(positions, indices, {
      cs: CELL,
      ch: CELL_HEIGHT,
      walkableRadius: Math.ceil(BODY / CELL),
      walkableHeight: Math.ceil(movement.height / CELL_HEIGHT),
      walkableClimb: Math.round(movement.stepHeight / CELL_HEIGHT),
      walkableSlopeAngle: 45,
      maxSimplificationError: 1,
    });
    if (!result.success) throw new Error(`navmesh: ${result.error}`);
    this.query = new NavMeshQuery(result.navMesh);
    // หลังคาและด้านในกล่องทึบเดินไปไม่ถึง: เก็บเฉพาะผืนที่ต่อกับจุดเกิด
    const roots = map.spawns.map((p) => this.query.findNearestPoly({ y: 0, ...p }, { halfExtents: SEARCH }).nearestRef).filter((ref) => ref > 0);
    floodFillPruneNavMesh(result.navMesh, roots);
  }

  /** จุดเลี้ยวที่ต้องเดินผ่านจนถึงปลายทาง ว่าง = ไปไม่ได้ */
  path(from: Point, to: Point): Spot[] {
    const start = this.nearest(from);
    const end = this.nearest(to);
    if (!start || !end) return [];
    const { success, path } = this.query.computePath(start, end);
    return success ? path.slice(1).map(({ x, y, z }) => ({ x, y, z })) : [];
  }

  nearest(p: Point): Spot | null {
    const { success, polyRef, point } = this.query.findClosestPoint({ y: 0, ...p }, { halfExtents: SEARCH });
    return success && polyRef ? { x: point.x, y: point.y, z: point.z } : null;
  }

  /** จุดสุ่มที่เดินถึงได้ รอบ ๆ จุดนี้ */
  around(p: Point, radius: number): Spot | null {
    const at = this.nearest(p);
    if (!at) return null;
    const { success, randomPoint } = this.query.findRandomPointAroundCircle(at, radius);
    return success ? { x: randomPoint.x, y: randomPoint.y, z: randomPoint.z } : null;
  }

  anywhere(): Spot | null {
    const { success, randomPoint } = this.query.findRandomPoint();
    return success ? { x: randomPoint.x, y: randomPoint.y, z: randomPoint.z } : null;
  }
}

let shared: NavMesh | undefined; // แมปเดียวกันทุกห้อง สร้างครั้งเดียว
export const navMeshOf = (map: GameMap): NavMesh => (map === defaultMap ? (shared ??= new NavMesh(map)) : new NavMesh(map));
