import { describe, expect, it } from 'vitest';
import { weapons } from '@game/shared/weapons.ts';
import { Gun } from '../client/src/player/gun.ts';

/** กดยิงค้าง 1 วินาที แล้วปล่อย 0.3 วินาที */
function spray(fps: number, stats = weapons.smg) {
  const gun = new Gun();
  let shots = 0;
  let peak = 0;
  const dt = 1 / fps;
  for (let i = 1; i <= Math.round(1.3 * fps); i++) {
    const now = i * dt * 1000;
    if (gun.update(dt, now, { stats, trigger: now <= 1000, aiming: false, blocked: false })) {
      shots++;
      gun.shot(now, stats);
    }
    peak = Math.min(peak, gun.pitch);
  }
  return { shots, peak, pitch: gun.pitch, bloom: gun.bloom };
}

describe('ความรู้สึกปืน', () => {
  it.each([30, 60, 144, 240])('อัตรายิงและแรงดีดเท่ากันที่ %i FPS', (fps) => {
    const base = spray(1000);
    const now = spray(fps);
    expect(Math.abs(now.shots - base.shots)).toBeLessThanOrEqual(1);
    expect(now.peak / base.peak).toBeGreaterThan(0.9);
    expect(now.peak / base.peak).toBeLessThan(1.1);
    expect(Math.abs(now.bloom - base.bloom)).toBeLessThan(0.2);
  });

  it('กดก่อนปืนพร้อมเล็กน้อยยังยิงให้ แต่กดทิ้งไว้นานไม่ยิง', () => {
    const run = (readyAt: number) => {
      const gun = new Gun();
      gun.press(0);
      let shots = 0;
      for (let now = 0; now < 1000; now += 16) if (gun.update(0.016, now, { stats: weapons.pistol, trigger: true, aiming: false, blocked: now < readyAt })) shots++;
      return shots;
    };
    expect(run(150)).toBe(1); // ปืนพกกดค้างได้นัดเดียว
    expect(run(400)).toBe(0);
  });

  it('ลากสวนแรงดีดแล้วเป้าไม่จมหลังคืนตัว และ reset ล้างทุกอย่าง', () => {
    const gun = new Gun();
    gun.shot(0, weapons.rifle);
    const kick = -gun.pitch;
    expect(gun.absorb(kick * 2)).toBeCloseTo(kick);
    expect(gun.pitch).toBeCloseTo(0);
    expect(gun.absorb(-1)).toBe(0);
    gun.reset();
    expect(gun).toMatchObject({ aim: 0, bloom: 0, pitch: 0, yaw: 0 });
  });
});
