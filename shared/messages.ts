// รูปแบบข้อความระหว่างผู้เล่นกับเซิร์ฟเวอร์ (SPEC ข้อ 4.3)
import type { Surface } from './surfaces.ts';
import type { ModId, WeaponId } from './weapons.ts';

export type Phase = 'WAITING' | 'COUNTDOWN' | 'PLAYING' | 'OVERTIME' | 'ENDED';

export interface JoinOptions {
  name: string;
  private?: boolean;
  roomName?: string; // เฉพาะตอนสร้างห้อง
  maxPlayers?: number; // เฉพาะตอนสร้างห้อง
  bots?: boolean; // ห้องทดสอบ: เล่นคนเดียวกับบอทยืนนิ่ง
}

export const ClientMessage = {
  ready: 'ready',
  input: 'input',
  fire: 'fire',
  reload: 'reload',
  flashlight: 'flashlight',
  switchWeapon: 'switch',
  pickup: 'pickup',
  heal: 'heal',
  loud: 'loud',
  micStatus: 'micStatus',
  voice: 'voice', // ไบต์ Opus หนึ่งเฟรม
  startMatch: 'startMatch',
  setReady: 'setReady', // ล็อบบี้ห้องส่วนตัว: true/false
} as const;

export interface FireMessage {
  seq: number; // input ล่าสุดตอนกดยิง
  renderTick: number; // tick ของผู้เล่นอื่นที่เห็นบนจอตอนยิง
  yaw: number;
  pitch: number;
}

export interface RosterEntry {
  id: number;
  name: string;
}

export interface LobbyPlayer extends RosterEntry {
  ready: boolean;
}

export interface LobbyMessage {
  code: string;
  isPrivate: boolean;
  yourId: number;
  hostId: number;
  phase: Phase;
  countdownSec: number;
  roomName: string; // ว่าง = ไม่ได้ตั้งชื่อ
  maxPlayers: number;
  players: LobbyPlayer[];
}

export interface PhaseMessage {
  phase: Phase;
  countdownSec: number;
}

export interface HitMessage {
  shooter: number;
  target: number;
}

export interface DeathMessage {
  target: number;
  killer: number | null; // null = ไม่ใช่ผู้เล่น
  cause: 'player' | 'listener' | 'left';
}

/** ช่องปืน: ปืนพกติดตัว หรือปืนยาวที่เก็บมา */
export type WeaponSlot = 'sidearm' | 'primary';
export type ItemKind = Exclude<WeaponId, 'pistol'> | ModId | 'med';

export interface ItemEntry {
  id: number;
  kind: ItemKind;
  x: number;
  y: number;
  z: number;
}

export interface Impact {
  at: [number, number, number];
  normal: [number, number, number];
  surface: Surface;
}

export interface ShotMessage {
  id: number; // 0 = อยู่ใกล้จุดตกแต่ไม่ได้ยินปืน จึงไม่บอกว่าใครยิง
  weapon: WeaponId;
  quiet: boolean; // ใส่ที่เก็บเสียง
  from: [number, number, number] | null; // ระดับตาของคนยิง
  end: [number, number, number];
  impacts: Impact[];
}

export interface JumpscareMessage {
  variant: number; // 0..2
}

export interface RevealMessage {
  positions: { id: number; x: number; y: number; z: number }[];
  durationSec: number;
}

export interface ResultMessage {
  winner: number | null; // null = เสมอ
  stats: { id: number; name: string; kills: number; survivedSec: number }[];
}

export interface ServerMessages {
  lobby: LobbyMessage;
  phase: PhaseMessage;
  snapshot: Uint8Array;
  hit: HitMessage;
  death: DeathMessage;
  reveal: RevealMessage;
  result: ResultMessage;
  items: ItemEntry[];
  shot: ShotMessage;
  jumpscare: JumpscareMessage;
  voice: Uint8Array; // [id ผู้พูด, 1 = ช่องคนตาย, ...Opus]
}
