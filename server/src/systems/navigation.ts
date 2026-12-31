// หาเส้นทางบนตาราง 1 เมตร หลายชั้น: แมปเป็นกล่องแนวแกน จึงไม่ต้องใช้ navmesh เต็มรูปแบบ
import { bottomOf, topOf, type Box, type GameMap, type Point } from '@game/shared/map.ts';
import { movement } from '@game/shared/config.ts';
import { near } from '@game/shared/space.ts';
import { kindOf } from '@game/shared/surfaces.ts';

const CLEARANCE = 0.4;
const HEADROOM = 1.9;
const LEDGE = 0.6; // ขั้นบันไดถัดไปที่อยู่ในระยะเผื่อไม่นับเป็นกำแพง
const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

export type Spot = Required<Point>;

const holds = (b: Box, x: number, z: number, margin = 0) => Math.abs(x - b.x) < b.w / 2 + margin && Math.abs(z - b.z) < b.d / 2 + margin;

export class Navigation {
  private readonly size: number;
  private readonly spots: Spot[] = [];
  private readonly cells: number[][]; // ช่องตาราง -> โหนดแต่ละชั้น
  private links: number[][] = []; // เพื่อนบ้านคำนวณครั้งเดียวตอนสร้าง
  // พื้นที่ทำงานของ A* ใช้ซ้ำทุกครั้ง run บอกว่าค่าเป็นของรอบไหน จึงไม่ต้องล้าง
  private readonly cost: Float64Array;
  private readonly parent: Int32Array;
  private readonly stamp: Uint32Array;
  private run = 0;

  constructor(private readonly map: GameMap) {
    this.size = Math.floor(map.size);
    this.cells = Array.from({ length: this.size * this.size }, () => []);
    const edge = map.size / 2 - CLEARANCE;
    this.cells.forEach((cell, i) => {
      const x = (i % this.size) + 0.5 - this.size / 2;
      const z = Math.floor(i / this.size) + 0.5 - this.size / 2;
      if (Math.abs(x) > edge || Math.abs(z) > edge) return;
      const heights = [0, ...near(map, x, z).filter((b) => kindOf(b.kind).walkable && holds(b, x, z)).map(topOf)];
      for (const y of new Set(heights)) {
        if (heights.some((h) => h > y && h <= y + LEDGE) || !this.clear(x, z, y)) continue;
        cell.push(this.spots.push({ x, y, z }) - 1);
      }
    });
    this.links = this.spots.map((_, i) => this.reachable(i));
    this.keepLargestArea();
    this.cost = new Float64Array(this.spots.length);
    this.parent = new Int32Array(this.spots.length);
    this.stamp = new Uint32Array(this.spots.length);
  }

  private clear(x: number, z: number, y: number): boolean {
    return !near(this.map, x, z).some((b) => {
      const from = y + (kindOf(b.kind).walkable ? LEDGE : 0.1);
      return topOf(b) > from && bottomOf(b) < y + HEADROOM && holds(b, x, z, CLEARANCE);
    });
  }

  /** เดินตรงจาก a ถึง b ได้โดยไม่ก้าวเกินขั้นบันได */
  private walkable(a: Spot, b: Spot): boolean {
    if (a.y === 0 && b.y === 0) return true; // พื้นดินราบทั้งแมป
    let y = a.y;
    for (let i = 1; i <= 10; i++) {
      const x = a.x + ((b.x - a.x) * i) / 10;
      const z = a.z + ((b.z - a.z) * i) / 10;
      let ground = 0;
      for (const box of near(this.map, x, z)) if (kindOf(box.kind).walkable && holds(box, x, z, 1e-6) && topOf(box) <= y + movement.stepHeight) ground = Math.max(ground, topOf(box));
      if (y - ground > movement.stepHeight) return false;
      y = ground;
    }
    return Math.abs(y - b.y) < 0.01;
  }

  private reachable(i: number): number[] {
    const from = this.spots[i];
    const cx = Math.floor(from.x + this.size / 2);
    const cz = Math.floor(from.z + this.size / 2);
    const at = (dx: number, dz: number) => {
      const x = cx + dx;
      const z = cz + dz;
      if (x < 0 || z < 0 || x >= this.size || z >= this.size) return undefined;
      return this.cells[z * this.size + x].find((n) => Math.abs(this.spots[n].y - from.y) <= 1 && this.walkable(from, this.spots[n]));
    };
    const open = DIRECTIONS.map(([dx, dz]) => at(dx, dz));
    return open.filter((n, k): n is number => {
      if (n === undefined) return false;
      const [dx, dz] = DIRECTIONS[k];
      // ไม่ตัดมุมกำแพง
      return !dx || !dz || (open[dx > 0 ? 0 : 1] !== undefined && open[dz > 0 ? 2 : 3] !== undefined);
    });
  }

  /** ช่องที่ถูกปิดล้อมถือเป็นกำแพง ทุกช่องว่างที่เหลือจึงเดินถึงกันได้ */
  private keepLargestArea(): void {
    const area = new Int32Array(this.spots.length);
    let best = 0;
    let bestSize = 0;
    let label = 0;
    for (let i = 0; i < area.length; i++) {
      if (area[i]) continue;
      const stack = [i];
      area[i] = ++label;
      let size = 0;
      while (stack.length > 0) {
        size++;
        for (const n of this.links[stack.pop()!]) {
          if (area[n]) continue;
          area[n] = label;
          stack.push(n);
        }
      }
      if (size > bestSize) [best, bestSize] = [label, size];
    }
    for (const cell of this.cells) for (let k = cell.length - 1; k >= 0; k--) if (area[cell[k]] !== best) cell.splice(k, 1);
  }

  private nearestOpen(p: Point): number {
    const y = p.y ?? 0;
    const clamp = (v: number) => Math.max(0, Math.min(this.size - 1, Math.floor(v + this.size / 2)));
    const cx = clamp(p.x);
    const cz = clamp(p.z);
    let best = -1;
    let bestDistance = Infinity;
    // ขยายวงออกไปจนเจอ คนละชั้นนับว่าไกลกว่า
    for (let r = 0; r < this.size && r - 1 < bestDistance; r++) {
      for (let z = Math.max(0, cz - r); z <= Math.min(this.size - 1, cz + r); z++) {
        const rim = Math.abs(z - cz) === r;
        for (let x = cx - r; x <= cx + r; x += rim ? 1 : 2 * r || 1) {
          if (x < 0 || x >= this.size) continue;
          for (const n of this.cells[z * this.size + x]) {
            const c = this.spots[n];
            const d = Math.hypot(c.x - p.x, c.z - p.z) + Math.max(0, Math.abs(c.y - y) - 1) * 4;
            if (d < bestDistance) [best, bestDistance] = [n, d];
          }
        }
      }
    }
    return best;
  }

  openPoints(): Spot[] {
    return this.cells.flatMap((cell) => cell.map((n) => this.spots[n]));
  }

  /** จุดที่ต้องเดินผ่านจนถึงปลายทาง (A*) */
  path(from: Point, to: Point): Spot[] {
    const { spots, cost, parent, stamp } = this;
    const start = this.nearestOpen(from);
    const goal = this.nearestOpen(to);
    if (start < 0 || goal < 0) return [];
    const run = ++this.run;
    const end = spots[goal];
    const guess = (i: number) => Math.hypot(spots[i].x - end.x, spots[i].z - end.z);
    const heap: [number, number][] = [];
    const push = (entry: [number, number]) => {
      let i = heap.push(entry) - 1;
      for (let up = (i - 1) >> 1; i > 0 && heap[up][0] > heap[i][0]; i = up, up = (i - 1) >> 1) [heap[up], heap[i]] = [heap[i], heap[up]];
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        for (let i = 0; ; ) {
          let small = i;
          for (let child = 2 * i + 1; child <= 2 * i + 2; child++) if (child < heap.length && heap[child][0] < heap[small][0]) small = child;
          if (small === i) break;
          [heap[small], heap[i]] = [heap[i], heap[small]];
          i = small;
        }
      }
      return top;
    };
    cost[start] = 0;
    parent[start] = -1;
    stamp[start] = run;
    push([guess(start), start]);
    while (heap.length > 0) {
      const [priority, i] = pop();
      if (i === goal) break;
      if (priority > cost[i] + guess(i) + 1e-6) continue;
      for (const n of this.links[i]) {
        const next = cost[i] + (spots[n].x !== spots[i].x && spots[n].z !== spots[i].z ? Math.SQRT2 : 1);
        if (stamp[n] === run && next >= cost[n]) continue;
        cost[n] = next;
        parent[n] = i;
        stamp[n] = run;
        push([next + guess(n), n]);
      }
    }
    if (stamp[goal] !== run) return [];
    const route: Spot[] = [];
    for (let i = goal; i !== -1 && i !== start; i = parent[i]) route.push(spots[i]);
    return route.reverse();
  }
}
