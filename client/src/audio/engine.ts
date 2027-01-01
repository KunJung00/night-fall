// เสียงทั้งหมดสังเคราะห์ในเครื่อง จึงไม่มีไฟล์ให้โหลดและไม่มีเรื่องสัญญาอนุญาต
import { wallsBetween } from '@game/shared/combat.ts';
import { map, type Zone } from '@game/shared/map.ts';
import type { Surface } from '@game/shared/surfaces.ts';
import { settings } from '../settings.ts';

const RATE = 48_000;
const noise = () => Math.random() * 2 - 1;
const TAU = Math.PI * 2;

/** noise ผ่าน low-pass อย่างง่าย: smooth ยิ่งน้อยยิ่งทุ้ม */
function softNoise(smooth: number) {
  let last = 0;
  return () => (last += (noise() - last) * smooth);
}

function shriek(low: number, high: number, wobble: number) {
  const air = softNoise(0.5);
  const phases = [0, 0, 0, 0];
  return (t: number) => {
    const glide = low + (high - low) * Math.min(1, t * 7) - t * 180;
    let sum = 0;
    [1, 1.06, 1.49, 2.03].forEach((ratio, i) => {
      phases[i] += (glide * ratio * (1 + 0.04 * Math.sin(t * wobble * TAU + i))) / RATE;
      sum += (phases[i] % 1) * 2 - 1;
    });
    return (sum * 0.16 + air() * 0.5) * Math.min(1, t * 60) * Math.min(1, (0.8 - t) * 6);
  };
}

const RECIPES = {
  pistol: () => {
    const body = softNoise(0.35);
    return [0.4, (t: number) => body() * 1.6 * Math.exp(-t * 22) + Math.sin(TAU * (60 * t + 7 * (1 - Math.exp(-t * 30)))) * 0.7 * Math.exp(-t * 16)] as const;
  },
  rifle: () => {
    const body = softNoise(0.55);
    return [0.3, (t: number) => body() * 1.5 * Math.exp(-t * 30) + Math.sin(TAU * (85 * t + 6 * (1 - Math.exp(-t * 40)))) * 0.5 * Math.exp(-t * 24)] as const;
  },
  smg: () => {
    const body = softNoise(0.7);
    return [0.22, (t: number) => body() * 1.3 * Math.exp(-t * 42) + Math.sin(TAU * (110 * t + 5 * (1 - Math.exp(-t * 50)))) * 0.4 * Math.exp(-t * 32)] as const;
  },
  // เสียงปืนระยะไกล: เหลือแต่ความทุ้มและหาง
  boom: () => {
    const low = softNoise(0.04);
    return [0.9, (t: number) => (low() * 3.2 + Math.sin(TAU * 48 * t) * 0.35 * Math.exp(-t * 9)) * Math.min(1, t * 120) * Math.exp(-t * 6)] as const;
  },
  muffled: () => {
    const puff = softNoise(0.22);
    return [0.2, (t: number) => puff() * 1.1 * Math.min(1, t * 400) * Math.exp(-t * 34)] as const;
  },
  // กลไกปืน: ลูกเลื่อนถอยแล้วกลับ
  bolt: () => [0.12, (t: number) => noise() * 0.3 * (Math.exp(-t * 260) + (t > 0.045 ? 0.8 * Math.exp(-(t - 0.045) * 220) : 0))] as const,
  casing: () => [0.35, (t: number) => [0, 0.09, 0.15].reduce((sum, at, i) => sum + (t > at ? Math.sin(TAU * (3900 + i * 420) * t) * Math.exp(-(t - at) * 60) * 0.2 * 0.6 ** i : 0), 0)] as const,
  impactDirt: () => {
    const soil = softNoise(0.18);
    return [0.12, (t: number) => soil() * 1.8 * Math.exp(-t * 45)] as const;
  },
  impactWood: () => [0.14, (t: number) => noise() * 0.35 * Math.exp(-t * 120) + Math.sin(TAU * 310 * t) * 0.5 * Math.exp(-t * 60)] as const,
  impactConcrete: () => [0.12, (t: number) => noise() * 0.6 * Math.exp(-t * 75)] as const,
  impactMetal: () => [0.5, (t: number) => noise() * 0.3 * Math.exp(-t * 200) + (Math.sin(TAU * 1730 * t) + Math.sin(TAU * 2610 * t) * 0.6) * 0.25 * Math.exp(-t * 13)] as const,
  impactFlesh: () => {
    const wet = softNoise(0.1);
    return [0.14, (t: number) => wet() * 2 * Math.exp(-t * 38)] as const;
  },
  reload: () => [0.5, (t: number) => noise() * 0.35 * (Math.exp(-t * 90) + (t > 0.32 ? Math.exp(-(t - 0.32) * 70) : 0))] as const,
  empty: () => [0.06, (t: number) => noise() * 0.3 * Math.exp(-t * 120)] as const,
  step: () => {
    const soil = softNoise(0.12);
    return [0.18, (t: number) => soil() * 1.8 * Math.min(1, t * 200) * Math.exp(-t * 28)] as const;
  },
  stepWood: () => {
    const board = softNoise(0.2);
    return [0.2, (t: number) => (board() * 0.9 + Math.sin(TAU * 130 * t) * 0.5) * Math.min(1, t * 300) * Math.exp(-t * 34)] as const;
  },
  stepHard: () => [0.12, (t: number) => noise() * 0.35 * Math.exp(-t * 70) + Math.sin(TAU * 210 * t) * 0.25 * Math.exp(-t * 50)] as const,
  hit: () => [0.07, (t: number) => Math.sin(TAU * 1500 * t) * 0.25 * Math.exp(-t * 60)] as const,
  hurt: () => {
    const thud = softNoise(0.08);
    return [0.35, (t: number) => (thud() * 2 + Math.sin(TAU * 70 * t) * 0.6) * Math.exp(-t * 14)] as const;
  },
  // บอทร้องตกใจ
  yell: () => {
    const air = softNoise(0.4);
    let phase = 0;
    return [0.9, (t: number) => {
      phase += (330 + 190 * Math.min(1, t * 9) - 150 * t + 14 * Math.sin(TAU * 27 * t)) / RATE;
      const saw = (phase % 1) * 2 - 1;
      return (saw * 0.45 * (0.6 + 0.4 * Math.sin(TAU * phase * 3)) + air() * 0.25) * Math.min(1, t * 40) * Math.min(1, (0.9 - t) * 4);
    }] as const;
  },
  // บอทพูดบนเครื่องที่ไม่มีเสียงอ่านภาษานั้น
  mumble: () => {
    const throat = softNoise(0.1);
    return [1.1, (t: number) => {
      const syllable = Math.max(0, Math.sin(TAU * 4.3 * t)) ** 0.7;
      const buzz = (((115 + 18 * Math.sin(TAU * 1.7 * t)) * t) % 1) * 2 - 1;
      return (buzz * 0.28 * (0.6 + 0.4 * Math.sin(TAU * 520 * t)) + throat() * 0.4) * syllable * Math.min(1, (1.1 - t) * 6);
    }] as const;
  },
  pickup: () => [0.16, (t: number) => Math.sin(TAU * (t < 0.07 ? 420 : 630) * t) * 0.2 * Math.exp(-t * 14)] as const,
  crack: () => {
    const at = [0, 0.05, 0.13, 0.17].map((x) => x + Math.random() * 0.03);
    return [0.3, (t: number) => noise() * 0.8 * at.reduce((sum, a) => sum + (t >= a ? Math.exp(-(t - a) * 260) : 0), 0)] as const;
  },
  breath: () => {
    const air = softNoise(0.2);
    const deep = softNoise(0.03);
    return [1.8, (t: number) => (air() - deep()) * (0.9 + 0.3 * Math.sin(TAU * 23 * t)) * Math.sin(Math.PI * Math.min(1, t / 1.8)) ** 2] as const;
  },
  scare0: () => [0.8, shriek(700, 1500, 9)] as const,
  scare1: () => [0.8, shriek(240, 520, 17)] as const,
  scare2: () => [0.8, shriek(1200, 900, 31)] as const,
  wind: () => {
    const low = softNoise(0.015);
    const mid = softNoise(0.05);
    // ความดังเป็นคาบลงตัวกับความยาว จึงวนได้โดยไม่สะดุด
    return [12, (t: number) => (low() * 2.4 + mid() * 0.35) * (0.55 + 0.3 * Math.sin((TAU * t) / 12) + 0.15 * Math.sin((TAU * t) / 4))] as const;
  },
  // เสียงเมนู
  uiHover: () => [0.05, (t: number) => Math.sin(TAU * 190 * t) * 0.1 * Math.exp(-t * 90)] as const,
  uiClick: () => {
    const wood = softNoise(0.25);
    return [0.14, (t: number) => wood() * 0.7 * Math.exp(-t * 60) + Math.sin(TAU * 92 * t) * 0.3 * Math.exp(-t * 34)] as const;
  },
  uiMove: () => {
    const air = softNoise(0.05);
    return [0.45, (t: number) => air() * 0.9 * Math.sin(Math.PI * Math.min(1, t / 0.45)) ** 2] as const;
  },
  uiFound: () => [1.6, (t: number) => [110, 165, 220.9].reduce((sum, f, i) => sum + (t > i * 0.14 ? Math.sin(TAU * f * t) * 0.2 * Math.exp(-(t - i * 0.14) * 3) : 0), 0)] as const,
  uiCount: () => [0.4, (t: number) => Math.sin(TAU * 52 * t) * 0.7 * (Math.exp(-t * 26) + (t > 0.16 ? 0.6 * Math.exp(-(t - 0.16) * 26) : 0))] as const,
  uiWarn: () => [0.55, (t: number) => (Math.sin(TAU * 311 * t) + Math.sin(TAU * 329 * t)) * 0.12 * Math.min(1, t * 80) * Math.exp(-((t % 0.24) * 9))] as const,
  uiDeath: () => {
    const rumble = softNoise(0.02);
    return [2.6, (t: number) => (rumble() * 2.6 + Math.sin(TAU * (88 * t - 11 * t * t)) * 0.45) * Math.min(1, t * 20) * Math.exp(-t * 1.5)] as const;
  },
  uiWin: () => [3, (t: number) => [130.8, 196, 261.6, 311.1].reduce((sum, f, i) => sum + (t > i * 0.22 ? Math.sin(TAU * f * t) * 0.14 * Math.min(1, (t - i * 0.22) * 8) : 0), 0) * Math.min(1, (3 - t) * 0.7)] as const,
} satisfies Record<string, () => readonly [number, (t: number) => number]>;

export type Sound = keyof typeof RECIPES;

export const audio = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
const limiter = audio.createDynamicsCompressor(); // เพดานความดัง: ผู้เล่นส่วนใหญ่ใส่หูฟัง
limiter.threshold.value = -12;
limiter.ratio.value = 12;
limiter.connect(audio.destination);
const effects = audio.createGain();
effects.connect(limiter);
export const voiceBus = audio.createGain();
voiceBus.connect(limiter);

export const MIN_VOICE = 0.1;
export function applyVolume() {
  effects.gain.value = settings.master * settings.volume;
  // ลดเสียงคนอื่นได้ แต่ปิดเงียบไม่ได้ (F8) เสียงหลักจึงกดแชทต่ำกว่านี้ไม่ได้
  voiceBus.gain.value = Math.max(MIN_VOICE, settings.master * settings.voiceVolume);
}
applyVolume();

/** เบราว์เซอร์ให้เริ่มเสียงได้หลังผู้เล่นกดอะไรสักอย่างเท่านั้น */
export const unlockAudio = () => void audio.resume().catch(() => {});

const buffers = new Map<Sound, AudioBuffer>();
function bufferOf(name: Sound): AudioBuffer {
  let buffer = buffers.get(name);
  if (!buffer) {
    const [seconds, wave] = RECIPES[name]();
    buffer = audio.createBuffer(1, Math.ceil(seconds * RATE), RATE);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.max(-1, Math.min(1, wave(i / RATE)));
    buffers.set(name, buffer);
  }
  return buffer;
}
export const prepareSounds = () => (Object.keys(RECIPES) as Sound[]).forEach(bufferOf);

const ear = { x: 0, y: 0, z: 0, yaw: 0 };
export function setEar(x: number, y: number, z: number, yaw: number) {
  ear.x = x;
  ear.y = y;
  ear.z = z;
  ear.yaw = yaw;
}

/** ความดังและซ้ายขวาเทียบกับหูผู้เล่น */
export function place(x: number, z: number, full: number, silent: number) {
  const dx = x - ear.x;
  const dz = z - ear.z;
  const distance = Math.hypot(dx, dz);
  const near = Math.max(0, Math.min(1, (silent - distance) / (silent - full)));
  const pan = distance < 0.3 ? 0 : Math.sin(Math.atan2(dx, dz) - ear.yaw) * 0.85;
  return { gain: near * near, pan };
}

// เสียงก้องสองแบบ เลือกตามที่อยู่ของต้นเสียง โหมดประหยัดไม่ใช้
function room(seconds: number, smooth: number, level: number): GainNode {
  const length = Math.ceil(seconds * RATE);
  const impulse = audio.createBuffer(1, length, RATE);
  const data = impulse.getChannelData(0);
  const tail = softNoise(smooth);
  for (let i = 0; i < length; i++) data[i] = tail() * (1 - i / length) ** 3;
  const send = audio.createGain();
  const convolver = new ConvolverNode(audio, { buffer: impulse });
  const wet = audio.createGain();
  wet.gain.value = level;
  send.connect(convolver).connect(wet).connect(effects);
  return send;
}
let rooms: { indoor: GainNode; outdoor: GainNode } | undefined;
const inside = (list: Zone[] | undefined, x: number, z: number) => !!list?.some((r) => Math.abs(x - r.x) < r.w / 2 && Math.abs(z - r.z) < r.d / 2);

// จำกัดจำนวนเสียงพร้อมกัน: เต็มแล้วตัดเสียงที่เบาที่สุดออก
const MAX_VOICES = settings.quality === 'high' ? 28 : 16;
const REPEAT_SEC = 0.025; // เสียงเดียวกันซ้อนกันถี่กว่านี้ฟังไม่ออก มีแต่ดังเกิน
interface Playing {
  source: AudioBufferSourceNode;
  level: GainNode;
  loudness: number;
}
const playing = new Set<Playing>();
const lastPlayed = new Map<Sound, { at: number; loudness: number }>();

function makeRoomFor(loudness: number): boolean {
  if (playing.size < MAX_VOICES) return true;
  let quietest: Playing | undefined;
  for (const p of playing) if (!quietest || p.loudness < quietest.loudness) quietest = p;
  if (!quietest || quietest.loudness >= loudness) return false;
  playing.delete(quietest);
  quietest.level.gain.setTargetAtTime(0, audio.currentTime, 0.005); // เฟดสั้น ๆ กันเสียงแตก
  quietest.source.stop(audio.currentTime + 0.03);
  return true;
}

export interface Source {
  x: number;
  y?: number;
  z: number;
  full: number;
  silent: number;
}
interface Options {
  echo?: number; // 0..1 ส่งเข้าเสียงก้อง
  pitch?: number;
  delay?: number;
}
const CUTOFF = [0, 1100, 520, 300]; // Hz ตามจำนวนกำแพงที่บัง
const DAMP = [1, 0.7, 0.45, 0.3];

export function play(name: Sound, volume = 1, at?: Source, { echo = 0, pitch = 1, delay = 0 }: Options = {}) {
  if (audio.state !== 'running') return;
  const { gain, pan } = at ? place(at.x, at.z, at.full, at.silent) : { gain: 1, pan: 0 };
  if (gain * volume < 0.005) return;
  const walls = at ? wallsBetween(ear, { x: at.x, y: at.y ?? ear.y, z: at.z }, map) : 0;
  const loudness = gain * volume * DAMP[walls];
  const now = audio.currentTime;
  const last = lastPlayed.get(name);
  if (last && now - last.at < REPEAT_SEC && loudness <= last.loudness) return;
  if (!makeRoomFor(loudness)) return;
  lastPlayed.set(name, { at: now, loudness });

  const source = audio.createBufferSource();
  source.buffer = bufferOf(name);
  source.playbackRate.value = pitch * (0.94 + Math.random() * 0.12);
  const level = audio.createGain();
  level.gain.value = loudness;
  let tail: AudioNode = source.connect(level);
  if (walls > 0) tail = tail.connect(new BiquadFilterNode(audio, { type: 'lowpass', frequency: CUTOFF[walls] }));
  if (pan !== 0) tail = tail.connect(new StereoPannerNode(audio, { pan }));
  tail.connect(effects);
  if (echo > 0 && settings.quality === 'high') {
    rooms ??= { indoor: room(0.45, 0.6, 0.5), outdoor: room(1.5, 0.12, 0.7) };
    const spot = at ?? ear;
    const send = new GainNode(audio, { gain: echo });
    tail.connect(send).connect(inside(map.indoor, spot.x, spot.z) ? rooms.indoor : rooms.outdoor);
  }
  const voice = { source, level, loudness };
  playing.add(voice);
  source.onended = () => {
    playing.delete(voice);
    level.disconnect();
  };
  source.start(now + delay);
}

const SOUND_SPEED = 343;
type GunSound = 'pistol' | 'rifle' | 'smg';

/** เสียงปืนหลายชั้น: ใกล้ได้ยินเสียงแตกกับกลไก ไกลเหลือเสียงทุ้มที่มาช้ากว่าแสง */
export function playShot(weapon: GunSound, quiet: boolean, at: { x: number; y: number; z: number } | null, hearRadius: number) {
  if (!at) {
    play(quiet ? 'muffled' : weapon, quiet ? 0.7 : 0.8, undefined, { echo: quiet ? 0.05 : 0.35 });
    return play('bolt', 0.5);
  }
  const delay = Math.hypot(at.x - ear.x, at.z - ear.z) / SOUND_SPEED;
  play(quiet ? 'muffled' : weapon, 1, { ...at, full: 4, silent: hearRadius * 0.7 }, { echo: quiet ? 0 : 0.3, delay });
  play('bolt', 0.5, { ...at, full: 1, silent: 12 }, { delay });
  if (!quiet) play('boom', 0.8, { ...at, full: 14, silent: hearRadius }, { echo: 0.4, delay });
}

const IMPACTS: Record<Surface, Sound> = { dirt: 'impactDirt', wood: 'impactWood', concrete: 'impactConcrete', metal: 'impactMetal', flesh: 'impactFlesh' };
export const playImpact = (surface: Surface, x: number, y: number, z: number) => play(IMPACTS[surface], 0.6, { x, y, z, full: 1.5, silent: 24 });

const STEPS: Record<Surface, Sound> = { dirt: 'step', wood: 'stepWood', concrete: 'stepHard', metal: 'stepHard', flesh: 'step' };
export const playStep = (surface: Surface, volume: number, at?: Source) => play(STEPS[surface], volume, at);

/** ปลอกตกพื้น: ดินแทบไม่มีเสียง ของแข็งกังวาน */
export const playCasing = (surface: Surface) => play('casing', surface === 'dirt' ? 0.08 : 0.35, undefined, { delay: 0.42 + Math.random() * 0.1, pitch: surface === 'wood' ? 0.8 : 1 });

export function startAmbience(): () => void {
  const source = audio.createBufferSource();
  source.buffer = bufferOf('wind');
  source.loop = true;
  const level = audio.createGain();
  level.gain.value = 0.5;
  source.connect(level).connect(effects);
  source.start();
  return () => source.stop();
}
