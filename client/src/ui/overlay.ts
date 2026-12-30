// สิ่งที่ลอยเหนือทุกหน้าจอ: แจ้งเตือน กล่องยืนยัน ม่านรอ และ tooltip
import { play } from '../audio/engine.ts';
import { t } from '../i18n/index.ts';
import { button, spinner } from './components.ts';
import { h } from './dom.ts';
import { icon } from './icons.ts';

const toasts = h('div', { id: 'toasts' });
toasts.setAttribute('role', 'status');
const tooltip = h('div', { id: 'tooltip', hidden: true });
document.body.append(toasts, tooltip);

type Kind = 'info' | 'ok' | 'warn' | 'error';
const ICONS = { info: 'info', ok: 'check', warn: 'warn', error: 'warn' } as const;

export function toast(text: string, kind: Kind = 'info') {
  // ข้อความเดิมยังอยู่: ต่ออายุแทนการซ้อน
  for (const old of [...toasts.children]) if (old.textContent === text) old.remove();
  while (toasts.children.length >= 3) toasts.firstElementChild!.remove();
  const el = h('div', { className: `toast ${kind}` }, icon(ICONS[kind]), h('span', { textContent: text }));
  toasts.append(el);
  if (kind === 'warn' || kind === 'error') play('uiWarn', 0.5);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 250);
  }, kind === 'error' ? 6000 : 3500);
}

/** หน้าใหญ่อย่างตายหรือสรุปผลเล่าเรื่องเองแล้ว */
export const clearToasts = () => toasts.replaceChildren();

/** กล่องโต้ตอบกลาง ใช้ <dialog> จึงกักโฟกัสและปิดด้วย Esc ให้เอง */
export function modal(o: { title: string; body: (Node | string)[]; actions: (close: () => void) => Node[] }) {
  const dialog = h('dialog', { className: 'modal' });
  const close = () => dialog.close();
  dialog.setAttribute('aria-label', o.title);
  dialog.append(h('h2', { className: 'heading', textContent: o.title }), ...o.body, h('div', { className: 'actions' }, ...o.actions(close)));
  dialog.onclose = () => dialog.remove();
  dialog.onclick = (e) => e.target === dialog && close();
  document.body.append(dialog);
  dialog.showModal();
  return close;
}

export const closeModals = () => document.querySelectorAll('dialog').forEach((d) => d.close());

export function confirm(title: string, text: string, yes: string, onYes: () => void) {
  modal({
    title,
    body: [h('p', { textContent: text })],
    actions: (close) => [button({ label: t('cancel'), onClick: close }), button({ label: yes, variant: 'primary', onClick: () => (close(), onYes()) })],
  });
}

let busy: { root: HTMLElement; timer: ReturnType<typeof setInterval> } | undefined;

/** ม่านระหว่างกลับเข้าห้อง นับเวลาที่เหลือจริงก่อนถูกนับว่าตาย */
export function showReconnecting(seconds: number, leave: () => void, expired: () => void) {
  hideReconnecting();
  closeModals();
  const text = h('p');
  let left = seconds;
  const paint = () => {
    if (left < 0) return expired(); // เซิร์ฟเวอร์นับว่าออกแล้ว ลองต่อก็ไม่มีประโยชน์
    text.textContent = t('reconnectLeft', { count: left-- });
  };
  paint();
  const root = h('div', { className: 'reconnect' }, spinner(), h('h2', { textContent: t('reconnecting') }), text, button({ label: t('leaveMatch'), icon: 'exit', onClick: leave }));
  root.setAttribute('role', 'alert');
  document.body.append(root);
  busy = { root, timer: setInterval(paint, 1000) };
}

export function hideReconnecting() {
  if (!busy) return;
  clearInterval(busy.timer);
  busy.root.remove();
  busy = undefined;
}

let tipFor: Element | undefined;
function showTip(target: EventTarget | null) {
  const el = target instanceof Element ? target.closest<HTMLElement>('[data-tip]') ?? undefined : undefined;
  if (el === tipFor) return;
  tipFor = el;
  tooltip.hidden = !el;
  if (!el) return;
  // dialog อยู่ชั้นบนสุดของเบราว์เซอร์ tooltip ต้องอยู่ในนั้นด้วย
  (el.closest('dialog') ?? document.body).append(tooltip);
  tooltip.textContent = el.dataset.tip!;
  const at = el.getBoundingClientRect();
  const box = tooltip.getBoundingClientRect();
  const x = Math.max(8, Math.min(innerWidth - box.width - 8, at.left + at.width / 2 - box.width / 2));
  const y = at.top - box.height - 8 < 8 ? at.bottom + 8 : at.top - box.height - 8;
  tooltip.style.transform = `translate(${x}px, ${y}px)`;
}
document.addEventListener('pointerover', (e) => e.pointerType === 'mouse' && showTip(e.target));
document.addEventListener('focusin', (e) => showTip(e.target));
document.addEventListener('focusout', () => showTip(null));
document.addEventListener('click', (e) => showTip((e.target as Element).closest?.('.hint-btn') ?? null));

// เสียงปุ่มทุกปุ่มมาจากที่เดียว
const PRESSABLE = 'button, input[type=range]';
let hovered: Element | null = null;
document.addEventListener('pointerover', (e) => {
  const el = (e.target as Element).closest(PRESSABLE);
  if (el === hovered) return;
  hovered = el;
  if (el && e.pointerType === 'mouse' && !(el as HTMLButtonElement).disabled) play('uiHover', 0.6);
});
document.addEventListener('click', (e) => {
  if ((e.target as Element).closest?.('button')) play('uiClick', 0.7);
}, true);
