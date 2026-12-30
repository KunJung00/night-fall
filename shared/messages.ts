// รูปแบบข้อความระหว่างผู้เล่นกับเซิร์ฟเวอร์ (SPEC ข้อ 4.3)
export type Phase = 'WAITING' | 'COUNTDOWN' | 'PLAYING' | 'OVERTIME' | 'ENDED';

export interface JoinOptions {
  name: string;
  private?: boolean;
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

export interface LobbyMessage {
  code: string;
  isPrivate: boolean;
  yourId: number;
  hostId: number;
  phase: Phase;
  countdownSec: number;
  players: RosterEntry[];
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

export type WeaponName = 'pistol' | 'rifle';

export interface ItemEntry {
  id: number;
  kind: 'rifle' | 'med';
  x: number;
  y: number;
  z: number;
}

export interface ShotMessage {
  id: number;
  weapon: WeaponName;
  x: number;
  y: number;
  z: number;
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
