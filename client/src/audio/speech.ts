// เสียงบอท: ใช้เสียงอ่านของเครื่องผู้เล่น ไม่มีไฟล์ให้โหลดและไม่มีค่าบริการ
// เสียงอ่านปรับซ้ายขวาไม่ได้ จึงคืนทิศไปแสดงในซับไตเติล เครื่องที่ไม่มีเสียงภาษานั้นได้ยินเป็นเสียงพึมพำแทน
import { voice } from '@game/shared/config.ts';
import type { SpeechMessage } from '@game/shared/messages.ts';
import { getLang } from '../i18n/index.ts';
import { place, play, voiceBus } from './engine.ts';
import { ignoreLoudFor, micOn } from './mic.ts';

const synth = 'speechSynthesis' in window ? speechSynthesis : undefined;
synth?.getVoices(); // บางเบราว์เซอร์เริ่มโหลดรายชื่อเสียงเมื่อถูกถามครั้งแรก

function voiceFor(lang: string): SpeechSynthesisVoice | undefined {
  const fits = (synth?.getVoices() ?? []).filter((v) => v.lang.toLowerCase().startsWith(lang));
  return fits.find((v) => v.localService) ?? fits[0]; // เสียงในเครื่องมาก่อน ไม่ต้องรอเน็ต
}

export function createSpeech(volumes: Map<number, number>) {
  return {
    /** คืนทิศ -1..1 ของคนพูดเทียบกับหน้าผู้เล่น หรือ null ถ้าไกลเกินได้ยิน */
    say(m: SpeechMessage, text: string): number | null {
      const [x, y, z] = m.from;
      const { gain, pan } = place(x, z, voice.fullRadius, voice.silentRadius);
      if (gain < 0.01) return null;
      const loud = volumes.get(m.id) ?? 1;
      const source = { x, y: y + 1.5, z, full: voice.fullRadius, silent: voice.silentRadius };
      const pitch = 0.75 + ((m.id * 0.37) % 1) * 0.6; // ตัวเดิมเสียงเดิมทั้งรอบ
      if (m.yell) {
        play('yell', loud, source, { echo: 0.4, pitch });
        return pan;
      }
      const speaker = voiceFor(getLang());
      if (!synth || !speaker || synth.speaking) {
        play('mumble', 0.7 * loud, source, { pitch });
        return pan;
      }
      const line = new SpeechSynthesisUtterance(text);
      line.voice = speaker;
      line.lang = speaker.lang;
      line.pitch = pitch;
      line.rate = 1.1;
      line.volume = Math.min(1, gain * loud * voiceBus.gain.value);
      // เสียงอ่านอยู่นอก AudioContext ตัวตัดเสียงสะท้อนของไมค์อาจไม่รู้จัก
      if (micOn() && line.volume > 0.3) ignoreLoudFor(1800);
      synth.speak(line);
      return pan;
    },
    dispose: () => synth?.cancel(),
  };
}
