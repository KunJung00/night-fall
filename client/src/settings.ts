// ค่าที่ผู้เล่นตั้งเอง เก็บในเครื่องเท่านั้น
const coarse = matchMedia('(pointer: coarse)').matches;

const defaults = {
  sensitivity: 1, // เมาส์
  touchSensitivity: 1,
  master: 1,
  volume: 0.8, // เอฟเฟกต์และเสียงเมนู
  voiceVolume: 1,
  quality: (coarse ? 'low' : 'high') as 'low' | 'high',
  resolution: 1, // สัดส่วนความละเอียดภาพ 3D
  brightness: 1,
  fps: coarse ? 60 : 0, // 0 = ตามรีเฟรชเรตของจอ
  mic: 'ask' as 'ask' | 'on' | 'off',
  micBaselineDb: null as number | null,
  micSensitivity: 0, // dB: มากขึ้น = เรียกผู้ฟังง่ายขึ้น
};

function load(): typeof defaults {
  try {
    const saved = JSON.parse(localStorage.getItem('settings') ?? '{}');
    // เดิมใช้ค่าเดียวทั้งเมาส์และจอสัมผัส
    return { ...defaults, ...saved, touchSensitivity: saved.touchSensitivity ?? saved.sensitivity ?? defaults.touchSensitivity };
  } catch {
    return { ...defaults };
  }
}

export const settings = load();
export const isTouch = coarse;

export function saveSettings(change: Partial<typeof defaults>) {
  Object.assign(settings, change);
  localStorage.setItem('settings', JSON.stringify(settings));
}

/** คืนค่าเริ่มต้น ยกเว้นไมค์ที่ปรับระดับไว้แล้ว */
export function resetSettings() {
  const { mic, micBaselineDb, ...rest } = defaults;
  saveSettings(rest);
}
