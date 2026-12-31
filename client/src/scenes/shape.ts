// ตัวสร้างรูปทรง: รวมหลายชิ้นเป็น mesh เดียวต่อวัสดุ ลายพื้นผิวคิดเป็นเมตรจึงไม่ยืดตามขนาด
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import type { Geometry } from './art.ts';

export type Vec = [number, number, number];
type Pair = [number, number];

const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: Vec, b: Vec): Vec => add(a, b, -1);
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec): Vec => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export interface TubeOptions {
  sides?: number;
  /** 2 = วงรี มากขึ้น = เหลี่ยมขึ้น */
  square?: number;
  cap?: boolean;
  /** ทิศที่ถือเป็นด้านหน้าของหน้าตัด (แกน ry) */
  front?: Vec;
  /** ขยับผิวเข้าออก ใช้ทำรอยยับและผิวขรุขระ */
  bump?: (along: number, angle: number) => number;
  /** ระยะห่างสูงสุดระหว่างวง (เมตร) ใส่แล้วเส้นทางจะโค้งนุ่มและมีวงพอให้ bump เห็นผล */
  detail?: number;
  /** ความมืดของแต่ละวง ใช้กับท่อที่ไม่ปิดปลาย */
  shade?: number[];
}

/** แบ่งเส้นทางให้ถี่ขึ้นตามเส้นโค้ง Catmull-Rom */
function smooth(path: Vec[], radii: Pair[], step: number): [Vec[], Pair[]] {
  const rows = path.map((p, i) => [...p, ...radii[i]]);
  const out: number[][] = [];
  for (let i = 0; i < rows.length - 1; i++) {
    const [a, b, c, d] = [rows[Math.max(0, i - 1)], rows[i], rows[i + 1], rows[Math.min(rows.length - 1, i + 2)]];
    const count = Math.max(1, Math.round(Math.hypot(...sub(path[i + 1], path[i])) / step));
    for (let k = 0; k < count; k++) {
      const t = k / count;
      out.push(b.map((v, j) => 0.5 * (2 * v + (c[j] - a[j]) * t + (2 * a[j] - 5 * v + 4 * c[j] - d[j]) * t * t + (3 * v - a[j] - 3 * c[j] + d[j]) * t * t * t)));
    }
  }
  out.push(rows[rows.length - 1]);
  return [out.map((r) => r.slice(0, 3) as Vec), out.map((r) => [Math.max(0.001, r[3]), Math.max(0.001, r[4])])];
}

export class Shape {
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];
  color: Vec = [1, 1, 1];
  /** ขนาดลายหนึ่งแผ่นเป็นเมตร */
  tile = 1;

  get empty() {
    return this.indices.length === 0;
  }

  private vertex(p: Vec, n: Vec, u: number, v: number, shade = 1) {
    this.positions.push(...p);
    this.normals.push(...n);
    this.uvs.push(u, v);
    this.colors.push(this.color[0] * shade, this.color[1] * shade, this.color[2] * shade, 1);
    return this.positions.length / 3 - 1;
  }

  /** หันหน้าสามเหลี่ยมตามเส้นตั้งฉากเสมอ ไม่ต้องสนลำดับจุด */
  private triangle(a: number, b: number, c: number) {
    const p = (i: number): Vec => [this.positions[i * 3], this.positions[i * 3 + 1], this.positions[i * 3 + 2]];
    const face = cross(sub(p(a), p(b)), sub(p(c), p(b)));
    let facing = 0;
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) facing += face[k] * this.normals[i * 3 + k];
    if (facing >= 0) this.indices.push(a, b, c);
    else this.indices.push(a, c, b);
  }

  /** แผ่นสี่มุมเรียงรอบ */
  quad(corners: Vec[], uv: Pair[], normal?: Vec, shades: number[] = []) {
    const n = normal ?? unit(cross(sub(corners[0], corners[1]), sub(corners[2], corners[1])));
    const [a, b, c, d] = corners.map((p, i) => this.vertex(p, n, uv[i][0], uv[i][1], shades[i]));
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }

  /** กล่องแนวแกน ลายต่อเนื่องตามพิกัดโลก foot = ความมืดตรงโคน (จำลองเงาซอกพื้น) */
  box(at: Vec, size: Vec, o: { faces?: (n: Vec) => boolean; foot?: number; along?: 'x' | 'z' } = {}) {
    const [hx, hy, hz] = size.map((s) => s / 2);
    const t = this.tile;
    const axes: [Vec, Vec, Vec, number, number, number][] = [
      [[1, 0, 0], [0, 0, 1], [0, 1, 0], hx, hz, hy],
      [[0, 0, 1], [1, 0, 0], [0, 1, 0], hz, hx, hy],
      [[0, 1, 0], [1, 0, 0], [0, 0, 1], hy, hx, hz],
    ];
    for (const [axis, right, up, depth, w, h] of axes) {
      for (const side of [-1, 1]) {
        const n = axis.map((v) => v * side) as Vec;
        if (o.faces && !o.faces(n)) continue;
        const flat = axis[1] === 1;
        const turn = flat && o.along === 'x';
        const rows = !flat && o.foot !== undefined && h > 0.45 ? [-h, -h + 0.45, h] : [-h, h];
        for (let r = 0; r < rows.length - 1; r++) {
          const corner = (a: number, b: number) => add(add(add(at, n, depth), right, a * w), up, b);
          const corners = [corner(-1, rows[r]), corner(1, rows[r]), corner(1, rows[r + 1]), corner(-1, rows[r + 1])];
          const uv = corners.map((p): Pair => {
            const a = p[0] * right[0] + p[2] * right[2];
            const b = flat ? p[2] : p[1];
            return turn ? [b / t, a / t] : [a / t, b / t];
          });
          const low = !flat && r === 0 && o.foot !== undefined ? o.foot : 1;
          this.quad(corners, uv, n, [low, low, 1, 1]);
        }
      }
    }
  }

  /** ท่อผิวเรียบตามเส้นทาง: แขน ขา ลำตัว ลำต้น ลำกล้อง */
  tube(path: Vec[], radii: Pair[], o: TubeOptions = {}) {
    if (o.detail) [path, radii] = smooth(path, radii, o.detail);
    const sides = o.sides ?? 10;
    const power = 2 / (o.square ?? 2);
    const rings = path.map((p, i) => ({ p, r: radii[i] }));
    if (o.cap !== false) {
      const dome = (end: number, next: number) => {
        const out = unit(sub(path[end], path[next]));
        const [a, b] = radii[end];
        const r = Math.min(a, b);
        return [
          { p: add(path[end], out, r * 0.3), r: [a * 0.8, b * 0.8] as Pair },
          { p: add(path[end], out, r * 0.45), r: [a * 0.02, b * 0.02] as Pair },
        ];
      };
      const last = path.length - 1;
      rings.unshift(...dome(0, 1).reverse());
      rings.push(...dome(last, last - 1));
    }
    const around = Math.max(1, Math.round((2 * Math.PI * Math.max(...radii.map((r) => Math.max(...r)))) / this.tile));
    let along = 0;
    const grid = rings.map((ring, i) => {
      const before = rings[Math.max(0, i - 1)].p;
      const t = unit(sub(rings[Math.min(rings.length - 1, i + 1)].p, before));
      if (i > 0) along += Math.hypot(...sub(ring.p, before));
      let front = o.front ?? (Math.abs(t[1]) > 0.7 ? [0, 0, 1] : [0, 1, 0]);
      const side = unit(cross(front, t));
      front = cross(t, side);
      return Array.from({ length: sides + 1 }, (_, k) => {
        const angle = ((k % sides) / sides) * Math.PI * 2;
        const curve = (v: number) => Math.sign(v) * Math.abs(v) ** power;
        const grow = 1 + (o.bump?.(along, angle) ?? 0);
        const p = add(add(ring.p, side, curve(Math.cos(angle)) * ring.r[0] * grow), front as Vec, curve(Math.sin(angle)) * ring.r[1] * grow);
        return { p, u: (k / sides) * around, v: along / this.tile, axis: ring.p };
      });
    });
    const index = grid.map((row, i) =>
      row.map((v, k) => {
        const up = sub(grid[Math.min(grid.length - 1, i + 1)][k].p, grid[Math.max(0, i - 1)][k].p);
        const across = sub(row[(k + 1) % sides].p, row[(k - 1 + sides) % sides].p);
        let n = unit(cross(up, across));
        const out = sub(v.p, v.axis);
        if (Math.hypot(...n) < 0.5) n = unit(out);
        if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = [-n[0], -n[1], -n[2]];
        return this.vertex(v.p, n, v.u, v.v, o.shade?.[i]);
      }),
    );
    for (let i = 0; i < grid.length - 1; i++) {
      for (let k = 0; k < sides; k++) {
        this.triangle(index[i][k], index[i][k + 1], index[i + 1][k + 1]);
        this.triangle(index[i][k], index[i + 1][k + 1], index[i + 1][k]);
      }
    }
  }

  /** แผ่นหนาจากเงาด้านข้าง (z, y) ที่เป็นรูปนูน ลบมุมสองข้าง: ชิ้นส่วนปืน */
  plate(outline: Pair[], half: number, bevel = 0.004, x = 0) {
    const cz = outline.reduce((s, p) => s + p[0], 0) / outline.length;
    const cy = outline.reduce((s, p) => s + p[1], 0) / outline.length;
    const inner = outline.map(([z, y]): Pair => {
      const l = Math.hypot(z - cz, y - cy) || 1;
      const k = Math.max(0, 1 - (bevel * 1.4) / l);
      return [cz + (z - cz) * k, cy + (y - cy) * k];
    });
    const t = this.tile;
    const uv = (p: Vec, wide: number): Pair => [(p[2] + wide) / t, (p[1] + p[0]) / t];
    const strip = (a: Pair[], xa: number, b: Pair[], xb: number) => {
      for (let i = 0; i < a.length; i++) {
        const j = (i + 1) % a.length;
        const q: Vec[] = [[x + xa, a[i][1], a[i][0]], [x + xa, a[j][1], a[j][0]], [x + xb, b[j][1], b[j][0]], [x + xb, b[i][1], b[i][0]]];
        let n = unit(cross(sub(q[0], q[1]), sub(q[2], q[1])));
        const out: Vec = [(xa + xb) / 2, (a[i][1] + a[j][1]) / 2 - cy, (a[i][0] + a[j][0]) / 2 - cz];
        if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = [-n[0], -n[1], -n[2]];
        this.quad(q, q.map((p) => uv(p, 0)), n);
      }
    };
    const edge = Math.max(0, half - bevel);
    strip(outline, -edge, outline, edge);
    for (const side of [-1, 1]) {
      strip(outline, side * edge, inner, side * half);
      const n: Vec = [side, 0, 0];
      const ids = inner.map(([z, y]) => this.vertex([x + side * half, y, z], n, z / t, y / t));
      for (let i = 1; i < ids.length - 1; i++) this.triangle(ids[0], ids[i], ids[i + 1]);
    }
  }

  /** วางโมเดลสำเร็จรูปลงในชิ้นเดียวกัน */
  model(g: Geometry, at: Vec, scale: Vec = [1, 1, 1], yaw = 0) {
    const base = this.positions.length / 3;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (let i = 0; i < g.positions.length; i += 3) {
      const x = g.positions[i] * scale[0];
      const z = g.positions[i + 2] * scale[2];
      const nx = g.normals[i] / scale[0];
      const nz = g.normals[i + 2] / scale[2];
      this.vertex(
        [at[0] + x * c + z * s, at[1] + g.positions[i + 1] * scale[1], at[2] - x * s + z * c],
        unit([nx * c + nz * s, g.normals[i + 1] / scale[1], -nx * s + nz * c]),
        g.uvs[(i / 3) * 2],
        g.uvs[(i / 3) * 2 + 1],
      );
    }
    for (let i = 0; i < g.indices.length; i += 3) this.triangle(base + g.indices[i], base + g.indices[i + 1], base + g.indices[i + 2]);
  }

  mesh(name: string, material: Material, scene: Scene): Mesh {
    const mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = this.positions;
    data.normals = this.normals;
    data.uvs = this.uvs;
    data.colors = this.colors;
    data.indices = this.indices;
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    return mesh;
  }
}
