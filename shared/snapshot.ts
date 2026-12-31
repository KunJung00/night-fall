// Snapshot แบบ binary (SPEC 4.4: เฉลี่ยไม่เกิน 250 ไบต์)
import type { MoveState } from './movement.ts';
import { weaponIds, type WeaponId } from './weapons.ts';

export interface SelfSnapshot extends MoveState {
  hp: number;
  ammo: number;
  alive: boolean;
  reloading: boolean;
  flashlight: boolean;
  weapon: WeaponId; // ถืออยู่ในมือ
  primary: WeaponId | null; // ปืนยาวที่มี
  mods: number; // บิตของแต่งปืน (weapons.ts)
  hasMed: boolean;
  healing: boolean;
  reserve: number; // กระสุนสำรองของปืนยาว
  noise: number; // 0..100 ใช้เมื่อไม่มีไมค์
}

export interface OtherSnapshot {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  alive: boolean;
  crouching: boolean;
  flashlight: boolean;
  weapon: WeaponId;
}

export interface ListenerSnapshot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  chasing: boolean;
  moving: boolean;
}

export interface Snapshot {
  tick: number;
  ack: number;
  secondsLeft: number;
  aliveCount: number;
  self: SelfSnapshot;
  others: OtherSnapshot[];
  listener: ListenerSnapshot | null;
}

const HEADER = 46;
const LISTENER = 9;
const PER_OTHER = 11;
const TAU = Math.PI * 2;

const packYaw = (yaw: number) => Math.round(((((yaw % TAU) + TAU) % TAU) / TAU) * 65535);
const bits = (...flags: boolean[]) => flags.reduce((acc, on, i) => acc | (on ? 1 << i : 0), 0);
const bit = (value: number, i: number) => (value & (1 << i)) !== 0;

export function encodeSnapshot(s: Snapshot): Uint8Array {
  const bytes = new Uint8Array(HEADER + (s.listener ? LISTENER : 0) + s.others.length * PER_OTHER);
  const v = new DataView(bytes.buffer);
  v.setUint32(0, s.tick);
  v.setUint32(4, s.ack);
  v.setUint16(8, s.secondsLeft);
  v.setUint8(10, s.aliveCount);
  const me = s.self;
  v.setFloat32(11, me.x);
  v.setFloat32(15, me.y);
  v.setFloat32(19, me.z);
  v.setFloat32(23, me.vy);
  v.setFloat32(27, me.stamina);
  v.setUint8(31, bits(me.alive, me.crouching, me.flashlight, me.exhausted, me.reloading));
  v.setUint8(32, me.hp);
  v.setUint8(33, me.ammo);
  const l = s.listener;
  v.setUint8(34, bits(!!l, me.hasMed, me.healing));
  v.setUint8(35, me.reserve);
  v.setUint8(36, Math.round(me.noise));
  v.setFloat32(37, me.vx);
  v.setFloat32(41, me.vz);
  v.setUint8(45, weaponIds.indexOf(me.weapon) | ((me.primary ? weaponIds.indexOf(me.primary) : 0) << 2) | (me.mods << 4));
  if (l) {
    v.setInt16(HEADER, Math.round(l.x * 100));
    v.setInt16(HEADER + 2, Math.round(l.z * 100));
    v.setUint16(HEADER + 4, packYaw(l.yaw));
    v.setUint8(HEADER + 6, bits(l.chasing, l.moving));
    v.setInt16(HEADER + 7, Math.round(l.y * 100));
  }
  const start = HEADER + (l ? LISTENER : 0);
  s.others.forEach((p, i) => {
    const at = start + i * PER_OTHER;
    v.setUint8(at, p.id);
    v.setInt16(at + 1, Math.round(p.x * 100));
    v.setInt16(at + 3, Math.round(p.y * 100));
    v.setInt16(at + 5, Math.round(p.z * 100));
    v.setUint16(at + 7, packYaw(p.yaw));
    v.setInt8(at + 9, Math.round((p.pitch / (Math.PI / 2)) * 127));
    v.setUint8(at + 10, bits(p.alive, p.crouching, p.flashlight) | (weaponIds.indexOf(p.weapon) << 3));
  });
  return bytes;
}

export function decodeSnapshot(bytes: Uint8Array): Snapshot {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flags = v.getUint8(31);
  const gear = v.getUint8(34);
  const guns = v.getUint8(45);
  const hasListener = bit(gear, 0);
  const others: OtherSnapshot[] = [];
  for (let at = HEADER + (hasListener ? LISTENER : 0); at < bytes.byteLength; at += PER_OTHER) {
    const f = v.getUint8(at + 10);
    others.push({
      id: v.getUint8(at),
      x: v.getInt16(at + 1) / 100,
      y: v.getInt16(at + 3) / 100,
      z: v.getInt16(at + 5) / 100,
      yaw: (v.getUint16(at + 7) / 65535) * TAU,
      pitch: (v.getInt8(at + 9) / 127) * (Math.PI / 2),
      alive: bit(f, 0),
      crouching: bit(f, 1),
      flashlight: bit(f, 2),
      weapon: weaponIds[(f >> 3) & 3],
    });
  }
  return {
    tick: v.getUint32(0),
    ack: v.getUint32(4),
    secondsLeft: v.getUint16(8),
    aliveCount: v.getUint8(10),
    self: {
      x: v.getFloat32(11),
      y: v.getFloat32(15),
      z: v.getFloat32(19),
      vy: v.getFloat32(23),
      stamina: v.getFloat32(27),
      alive: bit(flags, 0),
      crouching: bit(flags, 1),
      flashlight: bit(flags, 2),
      exhausted: bit(flags, 3),
      reloading: bit(flags, 4),
      hp: v.getUint8(32),
      ammo: v.getUint8(33),
      vx: v.getFloat32(37),
      vz: v.getFloat32(41),
      weapon: weaponIds[guns & 3],
      primary: (guns >> 2) & 3 ? weaponIds[(guns >> 2) & 3] : null,
      mods: guns >> 4,
      hasMed: bit(gear, 1),
      healing: bit(gear, 2),
      reserve: v.getUint8(35),
      noise: v.getUint8(36),
    },
    others,
    listener: hasListener
      ? {
          x: v.getInt16(HEADER) / 100,
          y: v.getInt16(HEADER + 7) / 100,
          z: v.getInt16(HEADER + 2) / 100,
          yaw: (v.getUint16(HEADER + 4) / 65535) * TAU,
          chasing: bit(v.getUint8(HEADER + 6), 0),
          moving: bit(v.getUint8(HEADER + 6), 1),
        }
      : null,
  };
}
