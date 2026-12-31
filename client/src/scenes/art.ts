// โหลดเท็กซ์เจอร์และโมเดล: เก็บในหน่วยความจำก่อนเข้าห้อง ฉากจึงไม่มีผนังที่ยังไม่ขึ้นตอนเริ่มรอบ
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { settings } from '../settings.ts';
import pack from '../art/models.bin?url';

const files = import.meta.glob<string>('../art/*.webp', { eager: true, query: '?url', import: 'default' });

export interface Geometry {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array;
}
export type ModelName = 'pistol' | 'pistolFar' | 'car' | 'med' | 'crate' | 'fernA' | 'fernB';

interface Head {
  v: number;
  i: number;
  lo: number[];
  hi: number[];
  uv: [number, number];
  p: number;
  n: number;
  u: number;
  x: number;
}

const urls = new Map<string, string>();
let models: Record<ModelName, Geometry> | undefined;

async function get(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`art ${r.status}`);
  return r;
}

/** ไฟล์: ความยาวหัว (u32), หัวเป็น JSON, แล้วตามด้วยข้อมูลที่ย่อเป็นจำนวนเต็ม */
function unpack(data: ArrayBuffer) {
  const size = new DataView(data).getUint32(0, true);
  const base = 4 + size;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size))) as Record<ModelName, Head>;
  return Object.fromEntries(
    Object.entries(head).map(([name, h]): [string, Geometry] => [
      name,
      {
        positions: Float32Array.from(new Uint16Array(data, base + h.p, h.v * 3), (q, i) => h.lo[i % 3] + (q / 65535) * (h.hi[i % 3] - h.lo[i % 3])),
        normals: Float32Array.from(new Int8Array(data, base + h.n, h.v * 3), (q) => q / 127),
        uvs: Float32Array.from(new Uint16Array(data, base + h.u, h.v * 2), (q) => h.uv[0] + (q / 65535) * (h.uv[1] - h.uv[0])),
        indices: new Uint16Array(data, base + h.x, h.i),
      },
    ]),
  ) as Record<ModelName, Geometry>;
}

/** โหมดประหยัดไม่ใช้ลายนูน (_n) และแผ่นเงาวาว (_s) จึงไม่โหลด */
export async function loadArt() {
  const wanted = Object.entries(files).filter(([path]) => settings.quality === 'high' || !/_[ns]\.webp$/.test(path));
  await Promise.all([
    models ?? get(pack).then(async (r) => void (models = unpack(await r.arrayBuffer()))),
    ...wanted.map(async ([path, url]) => {
      const name = path.slice(path.lastIndexOf('/') + 1, -5);
      if (!urls.has(name)) urls.set(name, URL.createObjectURL(await (await get(url)).blob()));
    }),
  ]);
}

export const model = (name: ModelName) => models![name];

export function texture(scene: Scene, name: string): Texture | null {
  const url = urls.get(name);
  if (!url) return null;
  const t = new Texture(url, scene);
  t.anisotropicFilteringLevel = settings.quality === 'high' ? 8 : 2;
  return t;
}
