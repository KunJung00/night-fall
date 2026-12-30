import { settings } from '../settings.ts';

/** ปรับเฉพาะภาพ 3D ช่วงแคบ (SPEC 3.4: ไม่ให้ความสว่างกลายเป็นข้อได้เปรียบ) */
export function applyBrightness() {
  const canvas = document.querySelector<HTMLElement>('#game')!;
  canvas.style.filter = settings.brightness === 1 ? '' : `brightness(${settings.brightness})`;
}

export const canFullscreen = document.fullscreenEnabled === true; // iPhone ไม่รองรับ
export const isFullscreen = () => document.fullscreenElement !== null;

export async function setFullscreen(on: boolean): Promise<boolean> {
  try {
    if (on) await document.documentElement.requestFullscreen();
    else if (isFullscreen()) await document.exitFullscreen();
  } catch {
    // เบราว์เซอร์ไม่อนุญาต: คืนสถานะจริง
  }
  return isFullscreen();
}
