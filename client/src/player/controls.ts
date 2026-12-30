import { Button } from '@game/shared/movement.ts';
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
  weapon(name: 'pistol' | 'rifle'): void;
  menu(): void;
}

export function createControls(canvas: HTMLCanvasElement, actions: Actions) {
  const down = new Set<string>();
  const look = { yaw: 0, pitch: 0 };
  const abort = new AbortController();
  const options = { signal: abort.signal };
  let held = false; // กดยิงค้าง
  let extra = 0; // ปุ่มจากจอสัมผัส
  let aimScale = 1;
  const locked = () => document.pointerLockElement === canvas;

  addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
    if (e.repeat) return;
    down.add(e.code);
    if (e.code === 'KeyR') actions.reload();
    if (e.code === 'KeyF') actions.flashlight();
    if (e.code === 'KeyE') actions.pickup();
    if (e.code === 'KeyH') actions.heal();
    if (e.code === 'Digit1') actions.weapon('pistol');
    if (e.code === 'Digit2') actions.weapon('rifle');
    if (e.code === 'Tab') actions.menu();
  }, options);
  addEventListener('keyup', (e) => down.delete(e.code), options);
  addEventListener('blur', () => {
    down.clear();
    held = false;
  }, options);
  const turn = (dx: number, dy: number, speed: number) => {
    speed *= settings.sensitivity * aimScale;
    look.yaw += dx * speed;
    look.pitch = Math.max(-1.5, Math.min(1.5, look.pitch + dy * speed));
  };
  // ล็อกเมาส์ไม่ได้ (เบราว์เซอร์ในแอป จอสัมผัส): กดค้างแล้วลากเพื่อหัน คลิกโดยไม่ลากคือยิง (จอสัมผัสมีปุ่มยิงแยก)
  let drag: { id: number; x: number; y: number; moved: number } | undefined;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (locked()) {
      held = true;
      return actions.fire();
    }
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    // บางเบราว์เซอร์คืน promise ที่ reject บางที่ไม่คืนอะไร
    if (e.pointerType === 'mouse') void Promise.resolve(canvas.requestPointerLock?.()).catch(() => {});
  }, options);
  addEventListener('pointermove', (e) => {
    if (locked() || drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.moved += Math.hypot(dx, dy);
    turn(dx, dy, 0.005);
  }, options);
  addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse') held = false;
    if (drag?.id !== e.pointerId) return;
    if (!locked() && drag.moved < 6 && e.pointerType === 'mouse') actions.fire();
    drag = undefined;
  }, options);
  addEventListener('pointercancel', () => (drag = undefined), options);
  addEventListener('mousemove', (e) => {
    if (locked()) turn(e.movementX, e.movementY, 0.0022);
  }, options);

  return {
    look,
    locked,
    turn,
    firing: () => held,
    setFiring: (on: boolean) => (held = on),
    setExtra: (mask: number) => (extra = mask),
    setAimScale: (scale: number) => (aimScale = scale),
    buttons: () => [...down].reduce((mask, code) => mask | (KEYS[code] ?? 0), extra),
    dispose() {
      abort.abort();
      if (locked()) document.exitPointerLock();
    },
  };
}
