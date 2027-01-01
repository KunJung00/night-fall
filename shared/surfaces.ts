// พื้นผิว: กำหนดการยิงทะลุ เสียงเท้า เสียงปลอกกระสุน และสีของสะเก็ด
export const surfaces = {
  // resist = พลังทะลุที่เสียไปต่อความหนา 1 เมตร (เทียบกับ penetration ของปืน)
  dirt: { resist: Infinity, color: [0.3, 0.25, 0.18] },
  wood: { resist: 1.8, color: [0.5, 0.38, 0.22] },
  concrete: { resist: 8, color: [0.55, 0.54, 0.52] },
  metal: { resist: 12, color: [1, 0.75, 0.35] },
  flesh: { resist: Infinity, color: [0.4, 0.02, 0.02] },
} as const satisfies Record<string, { resist: number; color: readonly [number, number, number] }>;

export type Surface = keyof typeof surfaces;

interface Kind {
  surface: Surface;
  walkable?: boolean; // ผู้ฟังเดินบนนี้ได้ (บอทดูจากรูปทรงแทน)
  muffles?: boolean; // บังเสียง
}

/** ชนิดกล่องใน map.json */
export const kinds: Record<string, Kind> = {
  fence: { surface: 'wood' },
  house: { surface: 'concrete', muffles: true },
  shed: { surface: 'wood', muffles: true },
  crate: { surface: 'wood' },
  tree: { surface: 'wood' },
  floor: { surface: 'wood', walkable: true, muffles: true },
  stair: { surface: 'wood', walkable: true },
  rail: { surface: 'wood' },
  log: { surface: 'wood' },
  rock: { surface: 'concrete' },
  wall: { surface: 'concrete', muffles: true },
  car: { surface: 'metal' },
};

const unknown: Kind = { surface: 'wood' };
export const kindOf = (kind: string): Kind => kinds[kind] ?? unknown;
export const surfaceOf = (kind: string): Surface => kindOf(kind).surface;
