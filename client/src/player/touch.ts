// จอสัมผัส: จอยซ้าย ปุ่มขวา ลากพื้นที่ว่างเพื่อหัน (SPEC ข้อ 5)
import { Button } from '@game/shared/movement.ts';
import type { Snapshot } from '@game/shared/snapshot.ts';
import { t } from '../i18n/index.ts';
import { icon, type IconName } from '../ui/icons.ts';
import { h } from '../ui/dom.ts';
import type { Actions, createControls } from './controls.ts';

const RADIUS = 56;

export function createTouch(controls: ReturnType<typeof createControls>, actions: Actions) {
  let stick = 0;
  let crouch = false;
  let jump = 0;
  let aiming = false;
  const apply = () => controls.setExtra(stick | (crouch ? Button.crouch : 0) | jump | (aiming ? Button.aim : 0));

  const knob = h('div', { className: 'knob' });
  const base = h('div', { className: 'stick' }, knob);
  let finger: number | undefined;
  const move = (e: PointerEvent) => {
    if (e.pointerId !== finger) return;
    const box = base.getBoundingClientRect();
    let dx = e.clientX - (box.left + box.width / 2);
    let dy = e.clientY - (box.top + box.height / 2);
    const length = Math.hypot(dx, dy);
    const push = Math.min(1, length / RADIUS);
    if (length > RADIUS) [dx, dy] = [(dx / length) * RADIUS, (dy / length) * RADIUS];
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    stick = 0;
    if (push > 0.25) {
      const nx = dx / (push * RADIUS);
      const ny = dy / (push * RADIUS);
      if (ny < -0.38) stick |= Button.forward;
      if (ny > 0.38) stick |= Button.back;
      if (nx < -0.38) stick |= Button.left;
      if (nx > 0.38) stick |= Button.right;
      if (push >= 1) stick |= Button.sprint; // ดันสุด = วิ่ง
    }
    apply();
  };
  const release = (e: PointerEvent) => {
    if (e.pointerId !== finger) return;
    finger = undefined;
    stick = 0;
    knob.style.transform = '';
    apply();
  };
  base.addEventListener('pointerdown', (e) => {
    finger = e.pointerId;
    base.setPointerCapture(e.pointerId);
    move(e);
  });
  base.addEventListener('pointermove', move);
  base.addEventListener('pointerup', release);
  base.addEventListener('pointercancel', release);

  const button = (name: string, symbol: IconName, label: string, press: () => void, lift?: () => void) => {
    const b = h('div', { className: `tbtn ${name}` }, icon(symbol));
    b.setAttribute('role', 'button');
    b.setAttribute('aria-label', label);
    b.addEventListener('pointerdown', (e) => {
      b.setPointerCapture(e.pointerId);
      b.classList.add('down');
      press();
    });
    const end = () => {
      b.classList.remove('down');
      lift?.();
    };
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
    return b;
  };

  // ปุ่มยิงลากเพื่อเล็งต่อได้
  let aim: { x: number; y: number } | undefined;
  const fire = button('fire', 'crosshair', t('btn.fire'), () => {
    controls.setFiring(true);
    actions.fire();
  }, () => {
    controls.setFiring(false);
    aim = undefined;
  });
  fire.addEventListener('pointerdown', (e) => (aim = { x: e.clientX, y: e.clientY }));
  fire.addEventListener('pointermove', (e) => {
    if (!aim) return;
    controls.turn(e.clientX - aim.x, e.clientY - aim.y, 0.005, true);
    aim = { x: e.clientX, y: e.clientY };
  });
  const crouchButton = button('crouch', 'crouch', t('btn.crouch'), () => {
    crouch = !crouch;
    crouchButton.classList.toggle('on', crouch);
    apply();
  });
  const jumpButton = button('jump', 'jump', t('btn.jump'), () => {
    jump = Button.jump;
    apply();
  }, () => {
    jump = 0;
    apply();
  });
  const aimButton = button('aim', 'target', t('btn.aim'), () => {
    aiming = !aiming;
    aimButton.classList.toggle('on', aiming);
    apply();
  });
  let sidearm = true;
  const swap = button('swap', 'rifle', t('btn.swap'), () => actions.weapon(sidearm ? 'primary' : 'sidearm'));
  const pick = button('pick', 'hand', t('btn.pickup'), actions.pickup);
  const heal = button('heal', 'med', t('btn.heal'), actions.heal);
  const light = button('light', 'flashlight', t('btn.light'), actions.flashlight);
  const root = h('div', { id: 'touch' },
    base, fire, aimButton, crouchButton, jumpButton, swap, pick, heal,
    button('reload', 'reload', t('btn.reload'), actions.reload),
    light,
  );
  document.body.append(root, h('div', { id: 'rotate' }, icon('rotate'), h('p', { textContent: t('rotate') })));

  let shown: IconName = 'rifle';
  let covered = false;
  return {
    cover: (on: boolean) => (covered = on),
    update(s: Snapshot, canPick: boolean) {
      root.hidden = covered || !s.self.alive;
      sidearm = s.self.weapon === 'pistol';
      swap.hidden = !s.self.primary;
      const other = sidearm ? (s.self.primary ?? 'rifle') : 'pistol';
      if (other !== shown) swap.replaceChildren(icon((shown = other)));
      light.classList.toggle('on', s.self.flashlight);
      pick.hidden = !canPick;
      heal.hidden = !s.self.hasMed;
    },
    dispose() {
      root.remove();
      document.querySelector('#rotate')?.remove();
    },
  };
}
