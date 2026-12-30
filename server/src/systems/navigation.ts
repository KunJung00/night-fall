// หาเส้นทางบนตาราง 1 เมตร: แมปเป็นกล่องแนวแกน จึงไม่ต้องใช้ navmesh เต็มรูปแบบ
import type { GameMap, Point } from '@game/shared/map.ts';

const CLEARANCE = 0.4;

export class Navigation {
  private readonly size: number;
  private readonly walls: Uint8Array;

  constructor(map: GameMap) {
    this.size = Math.floor(map.size);
    this.walls = new Uint8Array(this.size * this.size);
    for (let i = 0; i < this.walls.length; i++) {
      const p = this.center(i);
      const edge = map.size / 2 - CLEARANCE;
      const inside = map.boxes.some((b) => Math.abs(p.x - b.x) < b.w / 2 + CLEARANCE && Math.abs(p.z - b.z) < b.d / 2 + CLEARANCE);
      if (inside || Math.abs(p.x) > edge || Math.abs(p.z) > edge) this.walls[i] = 1;
    }
    this.keepLargestArea();
  }

  /** ช่องที่ถูกปิดล้อมถือเป็นกำแพง ทุกช่องว่างที่เหลือจึงเดินถึงกันได้ */
  private keepLargestArea(): void {
    const area = new Int32Array(this.walls.length);
    let best = 0;
    let bestSize = 0;
    let label = 0;
    for (let i = 0; i < area.length; i++) {
      if (this.walls[i] || area[i]) continue;
      const stack = [i];
      area[i] = ++label;
      let size = 0;
      while (stack.length > 0) {
        size++;
        for (const [n] of this.neighbours(stack.pop()!)) {
          if (area[n]) continue;
          area[n] = label;
          stack.push(n);
        }
      }
      if (size > bestSize) [best, bestSize] = [label, size];
    }
    area.forEach((a, i) => a !== best && (this.walls[i] = 1));
  }

  private center(i: number): Point {
    return { x: (i % this.size) + 0.5 - this.size / 2, z: Math.floor(i / this.size) + 0.5 - this.size / 2 };
  }

  private *neighbours(i: number): Generator<[number, number]> {
    const cx = i % this.size;
    const cz = Math.floor(i / this.size);
    const open = (x: number, z: number) => x >= 0 && z >= 0 && x < this.size && z < this.size && !this.walls[z * this.size + x];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dz) || !open(cx + dx, cz + dz)) continue;
        if (dx && dz && !(open(cx + dx, cz) && open(cx, cz + dz))) continue; // ไม่ตัดมุมกำแพง
        yield [(cz + dz) * this.size + cx + dx, dx && dz ? Math.SQRT2 : 1];
      }
    }
  }

  private nearestOpen(p: Point): number {
    const clamp = (v: number) => Math.max(0, Math.min(this.size - 1, Math.floor(v + this.size / 2)));
    const direct = clamp(p.z) * this.size + clamp(p.x);
    if (!this.walls[direct]) return direct;
    let best = direct;
    let bestDistance = Infinity;
    for (let i = 0; i < this.walls.length; i++) {
      if (this.walls[i]) continue;
      const c = this.center(i);
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bestDistance) [best, bestDistance] = [i, d];
    }
    return best;
  }

  openPoints(): Point[] {
    return Array.from(this.walls.keys()).filter((i) => !this.walls[i]).map((i) => this.center(i));
  }

  /** จุดที่ต้องเดินผ่านจนถึงปลายทาง (A*) */
  path(from: Point, to: Point): Point[] {
    const start = this.nearestOpen(from);
    const goal = this.nearestOpen(to);
    const end = this.center(goal);
    const guess = (i: number) => {
      const c = this.center(i);
      return Math.hypot(c.x - end.x, c.z - end.z);
    };
    const cost = new Float64Array(this.walls.length).fill(Infinity);
    const parent = new Int32Array(this.walls.length).fill(-1);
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
          for (const child of [2 * i + 1, 2 * i + 2]) if (child < heap.length && heap[child][0] < heap[small][0]) small = child;
          if (small === i) break;
          [heap[small], heap[i]] = [heap[i], heap[small]];
          i = small;
        }
      }
      return top;
    };
    cost[start] = 0;
    push([guess(start), start]);
    while (heap.length > 0) {
      const [priority, i] = pop();
      if (i === goal) break;
      if (priority > cost[i] + guess(i) + 1e-6) continue;
      for (const [n, step] of this.neighbours(i)) {
        const next = cost[i] + step;
        if (next >= cost[n]) continue;
        cost[n] = next;
        parent[n] = i;
        push([next + guess(n), n]);
      }
    }
    const route: Point[] = [];
    for (let i = goal; i !== -1 && i !== start; i = parent[i]) route.push(this.center(i));
    return route.reverse();
  }
}
