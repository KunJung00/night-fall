// ความรู้สึกของปืนฝั่งผู้เล่น: จังหวะยิง แรงดีด ยกเล็ง และขนาดเป้า ไม่แตะ DOM หรือฉาก จึงเทสต์ได้
// ผลจริงตัดสินที่เซิร์ฟเวอร์ (match.ts) ด้วยตัวเลขชุดเดียวกัน
import type { WeaponStats } from '@game/shared/weapons.ts';

const RAD = Math.PI / 180;
const BUFFER_MS = 220; // กดยิงก่อนปืนพร้อมเล็กน้อยแล้วยังนับ
const PATTERN_RESET_MS = 350;

export interface GunInput {
  stats: WeaponStats;
  trigger: boolean; // กดค้าง
  aiming: boolean;
  blocked: boolean; // รีโหลด ใช้ยา ชักปืน หรือเพิ่งหยุดวิ่ง
}

export class Gun {
  aim = 0; // 0..1
  bloom = 0; // องศา
  // แรงดีดที่บวกกับทิศมอง (เรเดียน) แยกจาก look เพื่อให้คืนตัวได้
  pitch = 0;
  yaw = 0;
  private wantUntil = 0;
  private nextShotAt = 0;
  private lastShotAt = -Infinity;
  private index = 0;

  press(now: number): void {
    this.wantUntil = now + BUFFER_MS;
  }

  /** อยากยิงอยู่: ใช้หยุดวิ่งเพื่อให้ปืนพร้อม */
  wants(now: number, input: Pick<GunInput, 'trigger' | 'stats'>): boolean {
    return now < this.wantUntil || (input.trigger && input.stats.auto);
  }

  /** เรียกทุกเฟรม คืน true เมื่อต้องยิงหนึ่งนัด ทุกค่าลดแบบ exponential หรือเชิงเส้นตามเวลา จึงไม่ขึ้นกับเฟรมเรต */
  update(dt: number, now: number, input: GunInput): boolean {
    const { stats } = input;
    this.aim = Math.max(0, Math.min(1, this.aim + ((input.aiming ? 1 : -1) * dt) / stats.adsSec));
    this.bloom = Math.max(0, this.bloom - stats.spread.decay * dt);
    const keep = Math.exp(-stats.recoil.recover * dt);
    this.pitch *= keep;
    this.yaw *= keep;
    if (input.blocked || now < this.nextShotAt || !this.wants(now, input)) return false;
    // ยกเศษเวลาของเฟรมไปนัดถัดไป อัตรายิงจึงเท่ากันทุกเฟรมเรต
    this.nextShotAt = Math.max(this.nextShotAt, now - dt * 1000) + 60_000 / stats.rpm;
    this.wantUntil = 0;
    return true;
  }

  /** หลังส่งนัดนี้แล้ว: ดีดและกระจายเพิ่ม */
  shot(now: number, { recoil, spread }: WeaponStats): void {
    if (now - this.lastShotAt > PATTERN_RESET_MS) this.index = 0;
    this.lastShotAt = now;
    this.pitch -= recoil.pitch * RAD * (1 - 0.25 * this.aim);
    this.yaw += recoil.yaw * RAD * recoil.pattern[this.index++ % recoil.pattern.length];
    this.bloom = Math.min(spread.max, this.bloom + spread.shot);
  }

  /** ผู้เล่นลากเมาส์สวนแรงดีด: หักจากแรงดีดก่อน คืนส่วนที่เหลือ เป้าจึงไม่จมหลังหยุดยิง */
  absorb(down: number): number {
    const used = Math.min(Math.max(0, down), Math.max(0, -this.pitch));
    this.pitch += used;
    return used;
  }

  delay(now: number, ms: number): void {
    this.nextShotAt = Math.max(this.nextShotAt, now + ms);
  }

  /** เปลี่ยนปืนหรือตาย: ไม่ให้มีอะไรค้าง */
  reset(): void {
    this.aim = this.bloom = this.pitch = this.yaw = this.wantUntil = this.nextShotAt = this.index = 0;
    this.lastShotAt = -Infinity;
  }
}
