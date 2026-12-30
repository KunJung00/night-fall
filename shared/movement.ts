// การเคลื่อนที่แบบ deterministic ใช้ทั้งเซิร์ฟเวอร์ (ตัดสิน) และเครื่องผู้เล่น (คาดการณ์)
import { movement as cfg, net } from './config.ts';
import type { Box, GameMap } from './map.ts';

export const Button = {
  forward: 1,
  back: 2,
  left: 4,
  right: 8,
  sprint: 16,
  crouch: 32,
  jump: 64,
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
  vy: number;
  stamina: number; // 0..1
  exhausted: boolean;
  crouching: boolean;
}

export const FIXED_DT = 1 / net.tickRate;

export function spawnState(x: number, z: number): MoveState {
  return { x, y: 0, z, vy: 0, stamina: 1, exhausted: false, crouching: false };
}

function overlaps(x: number, z: number, b: Box): boolean {
  const dx = x - Math.max(b.x - b.w / 2, Math.min(x, b.x + b.w / 2));
  const dz = z - Math.max(b.z - b.d / 2, Math.min(z, b.z + b.d / 2));
  return dx * dx + dz * dz < cfg.radius * cfg.radius - 1e-9;
}

function blocked(x: number, z: number, y: number, map: GameMap): boolean {
  const limit = map.size / 2 - cfg.radius;
  if (Math.abs(x) > limit || Math.abs(z) > limit) return true;
  return map.boxes.some((b) => y < b.h - 1e-6 && overlaps(x, z, b));
}

function groundAt(x: number, z: number, y: number, map: GameMap): number {
  let ground = 0;
  for (const b of map.boxes) {
    if (b.h <= y + 1e-6 && b.h > ground && overlaps(x, z, b)) ground = b.h;
  }
  return ground;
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

  out.crouching = held(Button.crouch);
  const sprinting = held(Button.sprint) && !out.crouching && !out.exhausted && len > 0;
  if (sprinting) {
    out.stamina = Math.max(0, out.stamina - dt / cfg.sprintSec);
    if (out.stamina === 0) out.exhausted = true;
  } else {
    out.stamina = Math.min(1, out.stamina + dt / cfg.staminaRecoverSec);
    if (out.stamina >= cfg.exhaustedUntil) out.exhausted = false;
  }
  const speed = out.crouching ? cfg.crouchSpeed : sprinting ? cfg.sprintSpeed : cfg.walkSpeed;

  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  const dx = (sin * fwd + cos * side) * speed * dt;
  const dz = (cos * fwd - sin * side) * speed * dt;
  // ขยับทีละแกนเพื่อให้ไถลไปตามกำแพงได้
  if (!blocked(out.x + dx, out.z, out.y, map)) out.x += dx;
  if (!blocked(out.x, out.z + dz, out.y, map)) out.z += dz;

  const ground = groundAt(out.x, out.z, out.y, map);
  if (held(Button.jump) && out.y <= ground + 1e-6) out.vy = Math.sqrt(2 * cfg.gravity * cfg.jumpHeight);
  out.y += out.vy * dt - 0.5 * cfg.gravity * dt * dt;
  out.vy -= cfg.gravity * dt;
  if (out.y <= ground) {
    out.y = ground;
    out.vy = 0;
  }
  return out;
}
