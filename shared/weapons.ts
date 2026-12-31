// ตารางอาวุธและของแต่งปืน ใช้ทั้งเซิร์ฟเวอร์ (ตัดสิน) และเครื่องผู้เล่น (ความรู้สึก)
// กติกา ★: ความเสียหายต่อนัดต้องต่ำกว่า 20 เพื่อให้ฆ่าได้ใน 6 นัดขึ้นไปเสมอ (มีเทสต์คุม)
import { movement } from './config.ts';

export const weaponIds = ['pistol', 'rifle', 'smg'] as const;
export type WeaponId = (typeof weaponIds)[number];
export const modIds = ['suppressor', 'grip', 'extmag'] as const;
export type ModId = (typeof modIds)[number];

export interface WeaponStats {
  auto: boolean;
  damage: number;
  falloff: readonly (readonly [distance: number, scale: number])[];
  rpm: number;
  mag: number;
  reserve: number;
  reloadSec: number;
  equipSec: number;
  adsSec: number;
  adsFov: number; // เรเดียน (ปกติ 1.2)
  penetration: number; // เทียบกับ resist ใน surfaces.ts
  noise: number; // ค่าเสียงต่อนัดของคนไม่ใช้ไมค์
  hearRadius: number;
  flash: boolean;
  /** องศา: hip/ads = ฐาน, move = เดินเต็มความเร็ว, air = ลอยอยู่, shot = เพิ่มต่อนัด, max = เพดานที่สะสม, decay = ลดต่อวินาที */
  spread: { hip: number; ads: number; move: number; air: number; shot: number; max: number; decay: number };
  /** องศาต่อนัด pattern = ทิศซ้ายขวาของนัดที่ n (-1..1), recover = อัตราคืนตัวต่อวินาที */
  recoil: { pitch: number; yaw: number; pattern: readonly number[]; recover: number };
  fits: readonly ModId[];
}

export const weapons: Record<WeaponId, WeaponStats> = {
  // ปืนติดตัว: แม่นนัดแรก
  pistol: {
    auto: false, damage: 15, falloff: [[15, 1], [40, 0.7]], rpm: 300, mag: 12, reserve: Infinity, reloadSec: 1.5,
    equipSec: 0.25, adsSec: 0.14, adsFov: 1.0, penetration: 0.4, noise: 12, hearRadius: 60, flash: true,
    spread: { hip: 0.7, ads: 0.15, move: 0.9, air: 4, shot: 0.7, max: 2, decay: 4 },
    recoil: { pitch: 1.1, yaw: 0.25, pattern: [0.2, -0.4, 0.5, -0.2], recover: 7 },
    fits: ['suppressor'],
  },
  // ระยะกลาง: ยิงทะลุผนังไม้ได้
  rifle: {
    auto: true, damage: 12, falloff: [[35, 1], [60, 0.85]], rpm: 600, mag: 30, reserve: 60, reloadSec: 2.4,
    equipSec: 0.45, adsSec: 0.22, adsFov: 0.8, penetration: 1.2, noise: 8, hearRadius: 60, flash: true,
    spread: { hip: 1.1, ads: 0.12, move: 1.4, air: 5, shot: 0.28, max: 1.6, decay: 3 },
    recoil: { pitch: 0.62, yaw: 0.4, pattern: [0, 0.2, -0.1, 0.4, 0.7, 0.8, 0.3, -0.4, -0.9, -1, -0.6, 0.1], recover: 3 },
    fits: ['suppressor', 'grip', 'extmag'],
  },
  // ประชิด: ฆ่าไวสุดในบ้าน แต่อ่อนลงเร็วตามระยะ
  smg: {
    auto: true, damage: 10, falloff: [[8, 1], [25, 0.6]], rpm: 800, mag: 25, reserve: 75, reloadSec: 1.9,
    equipSec: 0.3, adsSec: 0.15, adsFov: 0.95, penetration: 0.5, noise: 6, hearRadius: 50, flash: true,
    spread: { hip: 1.3, ads: 0.5, move: 0.6, air: 3, shot: 0.22, max: 1.8, decay: 4 },
    recoil: { pitch: 0.42, yaw: 0.5, pattern: [0.3, -0.5, 0.6, 0.2, -0.8, -0.3, 0.9, -0.2], recover: 4 },
    fits: ['suppressor', 'grip', 'extmag'],
  },
};

const mods: Record<ModId, (s: WeaponStats) => WeaponStats> = {
  suppressor: (s) => ({ ...s, noise: s.noise * 0.35, hearRadius: 25, flash: false }),
  grip: (s) => ({
    ...s,
    recoil: { ...s.recoil, pitch: s.recoil.pitch * 0.65, yaw: s.recoil.yaw * 0.65 },
    spread: { ...s.spread, shot: s.spread.shot * 0.75 },
  }),
  extmag: (s) => ({ ...s, mag: Math.round(s.mag * 1.5) }),
};

export const modBit = (id: ModId) => 1 << modIds.indexOf(id);

// คำนวณครั้งเดียวทุกแบบ การยิงจึงไม่สร้าง object ใหม่
const table = Object.fromEntries(
  weaponIds.map((id) => [
    id,
    Array.from({ length: 1 << modIds.length }, (_, mask) =>
      modIds.reduce((s, mod) => (mask & modBit(mod) && s.fits.includes(mod) ? mods[mod](s) : s), weapons[id])),
  ]),
) as Record<WeaponId, WeaponStats[]>;
/** ค่าของปืนหลังรวมของแต่ง (mask = บิตจาก modBit) */
export const statsOf = (id: WeaponId, mask = 0): WeaponStats => table[id][mask];

/** ความเสียหายตามระยะ คูณพลังที่เหลือหลังทะลุ */
export function damageAt(s: WeaponStats, distance: number, energy = 1): number {
  let scale = s.falloff[0][1];
  for (let i = 1; i < s.falloff.length; i++) {
    const [d0, s0] = s.falloff[i - 1];
    const [d1, s1] = s.falloff[i];
    if (distance > d0) scale = s0 + (s1 - s0) * Math.min(1, (distance - d0) / (d1 - d0));
  }
  return Math.max(1, Math.round(s.damage * scale * energy));
}

export interface Stance {
  aim: number; // 0..1
  speed: number;
  airborne: boolean;
  crouching: boolean;
  bloom: number;
}

/** รัศมีกรวยกระจายกระสุน (องศา) เซิร์ฟเวอร์ใช้สุ่ม เครื่องผู้เล่นใช้วาดเป้า */
export function spreadOf({ spread }: WeaponStats, s: Stance): number {
  const base = spread.hip + (spread.ads - spread.hip) * s.aim;
  const move = spread.move * Math.min(1, s.speed / movement.walkSpeed) * (1 - 0.5 * s.aim);
  return (base + move) * (s.crouching ? 0.8 : 1) + (s.airborne ? spread.air : 0) + s.bloom;
}
