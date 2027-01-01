// รูปแบบข้อความระหว่างผู้เล่นกับเซิร์ฟเวอร์ (SPEC ข้อ 4.3)
import type { Difficulty } from './config.ts';
import type { Surface } from './surfaces.ts';
import type { ModId, WeaponId } from './weapons.ts';

export type Phase = 'WAITING' | 'COUNTDOWN' | 'PLAYING' | 'OVERTIME' | 'ENDED';

export interface JoinOptions {
  name: string;
  private?: boolean;
  roomName?: string; // เฉพาะตอนสร้างห้อง
  maxPlayers?: number; // เฉพาะตอนสร้างห้อง
  bots?: boolean; // เล่นคนเดียวกับบอท
  difficulty?: Difficulty; // เฉพาะห้องบอท
  survival?: boolean; // เฉพาะห้องบอท: ร่วมทีมกับบอทสู้ผู้ฟัง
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
  nights?: number; // โหมดเอาชีวิตรอด: จำนวนคืนที่ผ่าน
  stats: { id: number; name: string; kills: number; survivedSec: number }[];
}

/** เรื่องที่บอทพูด ข้อความจริงอยู่ในไฟล์ภาษา: bot.<line>.<variant> */
export const speechLines = ['idle', 'noise', 'reply', 'spot', 'lost', 'hurt', 'kill', 'reload', 'heal', 'loot', 'scare', 'beast', 'overtime', 'truce', 'betray'] as const;
export type SpeechLine = (typeof speechLines)[number];
export const speechVariants = 3;

export interface SpeechMessage {
  id: number; // เจ้าของเสียง ผู้ฟังเลียนเสียงนี้ได้ แม้เจ้าของตายไปแล้ว
  from: [number, number, number]; // ที่มาจริงของเสียง
  line: SpeechLine;
  variant: number; // 0..speechVariants-1
  yell: boolean; // ร้องดังจนผู้ฟังได้ยิน
}

export interface NightMessage {
  night: number; // คืนนี้ หรือคืนที่กำลังจะมาถ้า dawn
  dawn: boolean; // ช่วงพัก
  total: number;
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
  speech: SpeechMessage;
  night: NightMessage;
  voice: Uint8Array; // [id ผู้พูด, 1 = ช่องคนตาย, ...Opus]
}
