import { Button } from '@game/shared/movement.ts';
import type { WeaponSlot } from '@game/shared/messages.ts';
import { settings } from '../settings.ts';

const KEYS: Record<string, number> = {
  KeyW: Button.forward,
  KeyS: Button.back,
  KeyA: Button.left,
  KeyD: Button.right,
  ShiftLeft: Button.sprint,
  ShiftRight: Button.sprint,
  KeyC: Button.crouch, // ปุ่มย่อหลัก: Ctrl+W ปิดแท็บ (SPEC ข้อ 5)
  ControlLeft: Button.crouch,
  Space: Button.jump,
};

export interface Actions {
  fire(): void;
  reload(): void;
  flashlight(): void;
  pickup(): void;
  heal(): void;
  weapon(slot: WeaponSlot): void;
  menu(): void;
  cycle(step: 1 | -1): void; // สลับคนที่ดูหลังตาย
}

export function createControls(canvas: HTMLCanvasElement, actions: Actions) {
  const down = new Set<string>();
  const look = { yaw: 0, pitch: 0 };
  const abort = new AbortController();
  const options = { signal: abort.signal };
  let held = false; // กดยิงค้าง
  let aiming = false; // คลิกขวาค้าง
  let extra = 0; // ปุ่มจากจอสัมผัส
  let aimScale = 1;
  let paused = false; // เมนูเปิดอยู่: ไม่รับปุ่มเล่น
  let spectating = false;
  const locked = () => document.pointerLockElement === canvas;

  addEventListener('keydown', (e) => {
    if (paused || e.defaultPrevented || e.target instanceof HTMLInputElement) return;
    if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Tab' || e.code === 'Escape') return actions.menu();
    if (spectating) {
      if (e.code === 'ArrowRight' || e.code === 'KeyD') actions.cycle(1);
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') actions.cycle(-1);
      return;
    }
    down.add(e.code);
    if (e.code === 'KeyR') actions.reload();
    if (e.code === 'KeyF') actions.flashlight();
    if (e.code === 'KeyE') actions.pickup();
    if (e.code === 'KeyH') actions.heal();
    if (e.code === 'Digit1') actions.weapon('sidearm');
    if (e.code === 'Digit2') actions.weapon('primary');
  }, options);
  addEventListener('keyup', (e) => down.delete(e.code), options);
  const letGo = () => {
    down.clear();
    held = false;
    aiming = false;
  };
  addEventListener('blur', letGo, options);
  // Esc ปลดเมาส์โดยเบราว์เซอร์ไม่ส่ง keydown มาให้ จึงเปิดเมนูจากตรงนี้
  document.addEventListener('pointerlockchange', () => {
    if (!locked() && !paused && !spectating) actions.menu();
  }, options);
  const lock = () => void Promise.resolve(canvas.requestPointerLock?.()).catch(() => {});
  const turn = (dx: number, dy: number, speed: number, touch = false) => {
    speed *= (touch ? settings.touchSensitivity : settings.sensitivity) * aimScale;
    look.yaw += dx * speed;
    look.pitch = Math.max(-1.5, Math.min(1.5, look.pitch + dy * speed));
  };
  // ล็อกเมาส์ไม่ได้ (เบราว์เซอร์ในแอป จอสัมผัส): กดค้างแล้วลากเพื่อหัน คลิกโดยไม่ลากคือยิง (จอสัมผัสมีปุ่มยิงแยก)
  let drag: { id: number; x: number; y: number; moved: number } | undefined;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), options);
  // กดปุ่มที่สองขณะปุ่มแรกค้างอยู่จะมาเป็น pointermove ไม่ใช่ pointerdown จึงดูจาก buttons ทุกครั้ง
  const syncButtons = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || !locked() || paused || spectating) return;
    const fire = (e.buttons & 1) !== 0;
    if (fire && !held) actions.fire();
    held = fire;
    aiming = (e.buttons & 2) !== 0;
  };
  for (const type of ['pointerdown', 'pointermove', 'pointerup'] as const) addEventListener(type, syncButtons, options);
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || paused) return;
    if (spectating) return actions.cycle(1);
    if (locked()) return; // syncButtons จัดการ
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    // บางเบราว์เซอร์คืน promise ที่ reject บางที่ไม่คืนอะไร
    if (e.pointerType === 'mouse') lock();
  }, options);
  addEventListener('pointermove', (e) => {
    if (locked() || drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.moved += Math.hypot(dx, dy);
    turn(dx, dy, 0.005, e.pointerType === 'touch');
  }, options);
  addEventListener('pointerup', (e) => {
    if (drag?.id !== e.pointerId) return;
    if (!locked() && drag.moved < 6 && e.pointerType === 'mouse') actions.fire();
    drag = undefined;
  }, options);
  addEventListener('pointercancel', () => (drag = undefined), options);
  addEventListener('mousemove', (e) => {
    if (locked() && !paused) turn(e.movementX, e.movementY, 0.0022);
  }, options);

  return {
    look,
    locked,
    turn,
    firing: () => held,
    setFiring: (on: boolean) => (held = on),
    setExtra: (mask: number) => (extra = mask),
    setAimScale: (scale: number) => (aimScale = scale),
    lock,
    setPaused(on: boolean) {
      paused = on;
      drag = undefined;
      letGo();
      if (on && locked()) document.exitPointerLock();
    },
    setSpectating() {
      spectating = true;
      drag = undefined;
      letGo();
      if (locked()) document.exitPointerLock();
    },
    buttons: () => paused ? 0 : [...down].reduce((mask, code) => mask | (KEYS[code] ?? 0), extra | (aiming ? Button.aim : 0)),
    dispose() {
      abort.abort();
      if (locked()) document.exitPointerLock();
    },
  };
}
