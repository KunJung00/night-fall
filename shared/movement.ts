// การเคลื่อนที่แบบ deterministic ใช้ทั้งเซิร์ฟเวอร์ (ตัดสิน) และเครื่องผู้เล่น (คาดการณ์)
import { movement as cfg, net } from './config.ts';
import { bottomOf, topOf, type Box, type GameMap } from './map.ts';
import { near } from './space.ts';
import { surfaceOf, type Surface } from './surfaces.ts';

export const Button = {
  forward: 1,
  back: 2,
  left: 4,
  right: 8,
  sprint: 16,
  crouch: 32,
  jump: 64,
  aim: 128,
} as const;

export interface Input {
  seq: number;
  buttons: number;
  yaw: number;
  pitch: number;
}

export interface MoveState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  stamina: number; // 0..1
  exhausted: boolean;
  crouching: boolean;
}

export const FIXED_DT = 1 / net.tickRate;
const EPS = 1e-4; // ต้องกว้างกว่าความคลาดเคลื่อนของ float32 ใน snapshot

export function spawnState(x: number, z: number): MoveState {
  return { x, y: 0, z, vx: 0, vy: 0, vz: 0, stamina: 1, exhausted: false, crouching: false };
}

/** ก้าวนี้วิ่งอยู่หรือไม่ */
export const sprinted = (before: MoveState, after: MoveState) => after.stamina < before.stamina;

function overlaps(x: number, z: number, b: Box): boolean {
  const dx = x - Math.max(b.x - b.w / 2, Math.min(x, b.x + b.w / 2));
  const dz = z - Math.max(b.z - b.d / 2, Math.min(z, b.z + b.d / 2));
  return dx * dx + dz * dz < cfg.radius * cfg.radius - 1e-9;
}

function blocked(x: number, z: number, y: number, height: number, map: GameMap): boolean {
  const limit = map.size / 2 - cfg.radius;
  if (Math.abs(x) > limit || Math.abs(z) > limit) return true;
  for (const b of near(map, x, z)) if (y < topOf(b) - EPS && y + height > bottomOf(b) + EPS && overlaps(x, z, b)) return true;
  return false;
}

/** กล่องสูงสุดใต้เท้าที่ไม่สูงกว่า y */
function boxUnder(x: number, z: number, y: number, map: GameMap): Box | undefined {
  let best: Box | undefined;
  for (const b of near(map, x, z)) if (topOf(b) <= y + EPS && (!best || topOf(b) > topOf(best)) && overlaps(x, z, b)) best = b;
  return best;
}

function groundAt(x: number, z: number, y: number, map: GameMap): number {
  const b = boxUnder(x, z, y, map);
  return b ? Math.max(0, topOf(b)) : 0;
}

export function surfaceUnder(at: { x: number; y: number; z: number }, map: GameMap): Surface {
  const b = boxUnder(at.x, at.z, at.y + 0.1, map);
  return b && topOf(b) > at.y - 0.3 ? surfaceOf(b.kind) : 'dirt';
}

/** ขยับหนึ่งแกน ถ้าติดขั้นเตี้ยให้ก้าวขึ้น */
function slide(s: MoveState, x: number, z: number, height: number, grounded: boolean, map: GameMap): boolean {
  if (!blocked(x, z, s.y, height, map)) {
    s.x = x;
    s.z = z;
    return true;
  }
  if (!grounded) return false;
  const step = groundAt(x, z, s.y + cfg.stepHeight, map);
  if (step <= s.y || blocked(x, z, step, height, map)) return false;
  s.x = x;
  s.z = z;
  s.y = step;
  return true;
}

export function stepMovement(s: MoveState, input: Input, map: GameMap, dt = FIXED_DT): MoveState {
  const held = (b: number) => (input.buttons & b) !== 0;
  const out = { ...s };

  let fwd = (held(Button.forward) ? 1 : 0) - (held(Button.back) ? 1 : 0);
  let side = (held(Button.right) ? 1 : 0) - (held(Button.left) ? 1 : 0);
  const len = Math.hypot(fwd, side);
  if (len > 0) {
    fwd /= len;
    side /= len;
  }

  // ปล่อยย่อใต้ของเตี้ย: ย่อต่อจนมีที่ให้ยืน
  out.crouching = held(Button.crouch) || (s.crouching && blocked(s.x, s.z, s.y, cfg.height, map));
  const height = out.crouching ? cfg.crouchHeight : cfg.height;
  const aiming = held(Button.aim);
  const sprinting = held(Button.sprint) && !aiming && !out.crouching && !out.exhausted && len > 0;
  if (sprinting) {
    out.stamina = Math.max(0, out.stamina - dt / cfg.sprintSec);
    if (out.stamina === 0) out.exhausted = true;
  } else {
    out.stamina = Math.min(1, out.stamina + dt / cfg.staminaRecoverSec);
    if (out.stamina >= cfg.exhaustedUntil) out.exhausted = false;
  }
  const speed = (out.crouching ? cfg.crouchSpeed : sprinting ? cfg.sprintSpeed : cfg.walkSpeed) * (aiming ? cfg.aimSpeed : 1);

  const wasGround = groundAt(s.x, s.z, s.y, map);
  const grounded = s.y <= wasGround + EPS;
  // เร่งเข้าหาความเร็วที่ต้องการ บนพื้นไว กลางอากาศช้า
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  const dvx = (sin * fwd + cos * side) * speed - out.vx;
  const dvz = (cos * fwd - sin * side) * speed - out.vz;
  const change = Math.hypot(dvx, dvz);
  const most = (grounded ? (len > 0 ? cfg.accel : cfg.friction) : len > 0 ? cfg.airAccel : 0) * dt;
  const k = change > most ? most / change : 1;
  out.vx += dvx * k;
  out.vz += dvz * k;

  // ขยับทีละแกนเพื่อให้ไถลไปตามกำแพงได้
  if (out.vx !== 0 && !slide(out, out.x + out.vx * dt, out.z, height, grounded, map)) out.vx = 0;
  if (out.vz !== 0 && !slide(out, out.x, out.z + out.vz * dt, height, grounded, map)) out.vz = 0;

  const ground = groundAt(out.x, out.z, out.y, map);
  const jumping = held(Button.jump) && grounded;
  if (jumping) out.vy = Math.sqrt(2 * cfg.gravity * cfg.jumpHeight);
  else if (grounded && out.y - ground <= cfg.stepHeight + EPS) {
    out.y = ground; // เดินลงบันไดโดยไม่ลอย
    out.vy = 0;
    return out;
  }
  let y = out.y + out.vy * dt - 0.5 * cfg.gravity * dt * dt;
  out.vy -= cfg.gravity * dt;
  if (y > out.y) {
    for (const b of near(map, out.x, out.z)) {
      const ceiling = bottomOf(b) - height;
      if (ceiling >= out.y - EPS && y > ceiling && overlaps(out.x, out.z, b)) {
        y = Math.max(out.y, ceiling);
        out.vy = Math.min(0, out.vy);
      }
    }
  }
  out.y = y;
  if (out.y <= ground) {
    out.y = ground;
    out.vy = 0;
  }
  return out;
}
