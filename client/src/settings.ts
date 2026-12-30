// ค่าที่ผู้เล่นตั้งเอง เก็บในเครื่องเท่านั้น
const coarse = matchMedia('(pointer: coarse)').matches;

const defaults = {
  sensitivity: 1,
  volume: 0.8,
  voiceVolume: 1,
  quality: (coarse ? 'low' : 'high') as 'low' | 'high',
  fps: coarse ? 60 : 0, // 0 = ตามรีเฟรชเรตของจอ
  mic: 'ask' as 'ask' | 'on' | 'off',
  micBaselineDb: null as number | null,
};

function load(): typeof defaults {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem('settings') ?? '{}') };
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
