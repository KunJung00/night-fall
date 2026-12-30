// เสียงทั้งหมดสังเคราะห์ในเครื่อง จึงไม่มีไฟล์ให้โหลดและไม่มีเรื่องสัญญาอนุญาต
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
  reload: () => [0.5, (t: number) => noise() * 0.35 * (Math.exp(-t * 90) + (t > 0.32 ? Math.exp(-(t - 0.32) * 70) : 0))] as const,
  empty: () => [0.06, (t: number) => noise() * 0.3 * Math.exp(-t * 120)] as const,
  step: () => {
    const soil = softNoise(0.12);
    return [0.18, (t: number) => soil() * 1.8 * Math.min(1, t * 200) * Math.exp(-t * 28)] as const;
  },
  hit: () => [0.07, (t: number) => Math.sin(TAU * 1500 * t) * 0.25 * Math.exp(-t * 60)] as const,
  hurt: () => {
    const thud = softNoise(0.08);
    return [0.35, (t: number) => (thud() * 2 + Math.sin(TAU * 70 * t) * 0.6) * Math.exp(-t * 14)] as const;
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

const ear = { x: 0, z: 0, yaw: 0 };
export const setEar = (x: number, z: number, yaw: number) => Object.assign(ear, { x, z, yaw });

/** ความดังและซ้ายขวาเทียบกับหูผู้เล่น */
export function place(x: number, z: number, full: number, silent: number) {
  const dx = x - ear.x;
  const dz = z - ear.z;
  const distance = Math.hypot(dx, dz);
  const near = Math.max(0, Math.min(1, (silent - distance) / (silent - full)));
  const pan = distance < 0.3 ? 0 : Math.sin(Math.atan2(dx, dz) - ear.yaw) * 0.85;
  return { gain: near * near, pan };
}

export function play(name: Sound, volume = 1, at?: { x: number; z: number; full: number; silent: number }) {
  const { gain, pan } = at ? place(at.x, at.z, at.full, at.silent) : { gain: 1, pan: 0 };
  if (gain * volume < 0.005 || audio.state !== 'running') return;
  const source = audio.createBufferSource();
  source.buffer = bufferOf(name);
  source.playbackRate.value = 0.94 + Math.random() * 0.12;
  const level = audio.createGain();
  level.gain.value = gain * volume;
  source.connect(level).connect(new StereoPannerNode(audio, { pan })).connect(effects);
  source.start();
}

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
