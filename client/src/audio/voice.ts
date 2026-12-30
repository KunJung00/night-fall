// เล่นเสียงแชทที่เซิร์ฟเวอร์คัดมาให้แล้ว ปรับดังเบาและซ้ายขวาตามตำแหน่ง (SPEC 3.8)
import { voice } from '@game/shared/config.ts';
import { audio, place, voiceBus } from './engine.ts';

interface Speaker {
  decoder: AudioDecoder;
  gain: GainNode;
  pan: StereoPannerNode;
  playAt: number;
  timestamp: number;
  heardAt: number;
}

export function createVoice(positionOf: (id: number) => { x: number; z: number } | undefined, volumes: Map<number, number>) {
  const speakers = new Map<number, Speaker>();

  function speakerOf(id: number): Speaker {
    const existing = speakers.get(id);
    if (existing && existing.decoder.state === 'configured') return existing;
    existing?.gain.disconnect();
    const gain = audio.createGain();
    const pan = audio.createStereoPanner();
    gain.connect(pan).connect(voiceBus);
    const speaker: Speaker = { gain, pan, playAt: 0, timestamp: 0, heardAt: 0, decoder: undefined! };
    speaker.decoder = new AudioDecoder({
      output(data) {
        const buffer = audio.createBuffer(1, data.numberOfFrames, data.sampleRate);
        data.copyTo(buffer.getChannelData(0), { planeIndex: 0, format: 'f32-planar' });
        data.close();
        const now = audio.currentTime;
        if (speaker.playAt < now) speaker.playAt = now + 0.08; // กันสะดุดจากเน็ตไม่นิ่ง
        if (speaker.playAt > now + 0.6) return; // ค้างสะสม: ทิ้งเพื่อไม่ให้ดีเลย์ยาว
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.connect(gain);
        source.start(speaker.playAt);
        speaker.playAt += buffer.duration;
      },
      error() {},
    });
    speaker.decoder.configure({ codec: 'opus', sampleRate: 48_000, numberOfChannels: 1 });
    speakers.set(id, speaker);
    return speaker;
  }

  return {
    receive(packet: Uint8Array) {
      const id = packet[0];
      if (typeof AudioDecoder === 'undefined' || audio.state !== 'running') return;
      const speaker = speakerOf(id);
      const at = positionOf(id);
      const { gain, pan } = packet[1] === 1 ? { gain: 1, pan: 0 } : at ? place(at.x, at.z, voice.fullRadius, voice.silentRadius) : { gain: 0, pan: 0 };
      speaker.gain.gain.setTargetAtTime(gain * (volumes.get(id) ?? 1), audio.currentTime, 0.05);
      speaker.pan.pan.setTargetAtTime(pan, audio.currentTime, 0.05);
      speaker.heardAt = performance.now();
      speaker.timestamp += voice.frameMs * 1000;
      speaker.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: speaker.timestamp, data: packet.slice(2) }));
    },
    speaking: (id: number) => performance.now() - (speakers.get(id)?.heardAt ?? -1e9) < 400,
    dispose() {
      for (const s of speakers.values()) {
        if (s.decoder.state !== 'closed') s.decoder.close();
        s.gain.disconnect();
      }
      speakers.clear();
    },
  };
}
