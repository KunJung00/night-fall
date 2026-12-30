// ไมค์ (SPEC 3.6): วัดความดังในเครื่อง ส่งออกแค่เหตุการณ์ loud กับเฟรมเสียงแชท ไม่บันทึกเสียง
import { noise, voice } from '@game/shared/config.ts';
import { saveSettings, settings } from '../settings.ts';
import { audio } from './engine.ts';

const WORKLET = `registerProcessor('tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(${(voice.frameMs * 48)}); this.size = 0; }
  process([input]) {
    const samples = input[0];
    if (samples) for (const s of samples) {
      this.block[this.size++] = s;
      if (this.size === this.block.length) { this.port.postMessage(this.block.slice()); this.size = 0; }
    }
    return true;
  }
});`;

const toDb = (rms: number) => 20 * Math.log10(Math.max(rms, 1e-6));

let stream: MediaStream | undefined;
let nodes: AudioNode[] = [];
let sampler: ReturnType<typeof setInterval> | undefined;
let encoder: AudioEncoder | undefined;
let db = -120;
let loudSince = 0;
let ignoreUntil = 0;
let talkingUntil = 0;

export const micEvents: { loud?: () => void; frame?: (bytes: Uint8Array) => void; status?: (on: boolean) => void } = {};

export const micOn = () => stream !== undefined;
export const micDb = () => db;
const baseline = () => Math.max(noise.minBaselineDb, settings.micBaselineDb ?? noise.minBaselineDb + 10);
export const loudThreshold = () => Math.min(noise.maxThresholdDb, baseline() + noise.micOverBaselineDb - settings.micSensitivity);

/** 0..1 โดย 1 = ดังพอเรียกผู้ฟัง */
export const micLevel = () => Math.max(0, Math.min(1, 1 + (db - loudThreshold()) / 40));

/** เสียงเกมที่ดังมากอาจรั่วจากลำโพงเข้าไมค์: ไม่นับช่วงนั้น */
export const ignoreLoudFor = (ms: number) => (ignoreUntil = Math.max(ignoreUntil, performance.now() + ms));

export async function startMic(): Promise<boolean> {
  if (stream) return true;
  let opened: MediaStream | undefined;
  try {
    opened = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, autoGainControl: false, noiseSuppression: false, channelCount: 1 },
    });
    const source = audio.createMediaStreamSource(opened);
    const analyser = audio.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
    nodes = [source, analyser];
    const samples = new Float32Array(analyser.fftSize);
    sampler = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      db = toDb(Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length));
      detect(performance.now());
    }, noise.micSampleMs);
    stream = opened;
    opened.getAudioTracks()[0].addEventListener('ended', stopMic); // ถอดไมค์หรือถอนสิทธิ์กลางเกม
  } catch {
    opened?.getTracks().forEach((t) => t.stop());
    return false;
  }
  // แชทเสียงใช้ไม่ได้ในบางเบราว์เซอร์ การวัดความดังต้องทำงานต่อ
  await startEncoder(nodes[0]).catch(() => {});
  if (!stream) return false;
  micEvents.status?.(true);
  return true;
}

function detect(now: number) {
  if (db > baseline() - 8) talkingUntil = now + 400;
  if (db < loudThreshold() || now < ignoreUntil) {
    loudSince = 0;
    return;
  }
  loudSince ||= now;
  if (now - loudSince < noise.micHoldMs) return;
  loudSince = 0;
  micEvents.loud?.();
}

async function startEncoder(source: AudioNode) {
  if (typeof AudioEncoder === 'undefined') return;
  const base: AudioEncoderConfig = { codec: 'opus', sampleRate: 48_000, numberOfChannels: 1, bitrate: voice.kbps * 1000 };
  const long: AudioEncoderConfig = { ...base, opus: { frameDuration: voice.frameMs * 1000 } };
  const config = (await AudioEncoder.isConfigSupported(long).catch(() => null))?.supported ? long : base;
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
  await audio.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
  if (!stream) return;

  encoder = new AudioEncoder({
    output(chunk) {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      micEvents.frame?.(bytes);
    },
    error: () => (encoder = undefined),
  });
  encoder.configure(config);
  const tap = new AudioWorkletNode(audio, 'tap', { numberOfOutputs: 1 });
  let timestamp = 0;
  tap.port.onmessage = ({ data }: MessageEvent<Float32Array<ArrayBuffer>>) => {
    timestamp += voice.frameMs * 1000;
    if (!encoder || !micEvents.frame || performance.now() > talkingUntil) return; // เงียบ = ไม่ส่ง ประหยัดข้อมูล
    const block = new AudioData({ format: 'f32', sampleRate: 48_000, numberOfFrames: data.length, numberOfChannels: 1, timestamp, data });
    encoder.encode(block);
    block.close();
  };
  source.connect(tap).connect(new GainNode(audio, { gain: 0 })).connect(audio.destination);
  nodes.push(tap);
}

export function stopMic() {
  if (!stream) return;
  clearInterval(sampler);
  stream.getTracks().forEach((t) => t.stop());
  stream = undefined;
  nodes.forEach((n) => n.disconnect());
  nodes = [];
  if (encoder?.state === 'configured') encoder.close();
  encoder = undefined;
  db = -120;
  micEvents.status?.(false);
}

/** ให้พูดปกติแล้วเก็บค่าเฉลี่ยเป็นฐาน */
export async function calibrate(onProgress: (left: number) => void): Promise<void> {
  const levels: number[] = [];
  const end = performance.now() + noise.calibrateSec * 1000;
  while (performance.now() < end) {
    onProgress(Math.ceil((end - performance.now()) / 1000));
    await new Promise((r) => setTimeout(r, noise.micSampleMs));
    levels.push(10 ** (db / 10));
  }
  // เฉลี่ยเฉพาะครึ่งที่ดังกว่า: ช่วงเว้นวรรคไม่ดึงฐานลง
  const top = levels.sort((a, b) => b - a).slice(0, Math.ceil(levels.length / 2));
  saveSettings({ micBaselineDb: 10 * Math.log10(top.reduce((a, b) => a + b, 0) / top.length) });
}
