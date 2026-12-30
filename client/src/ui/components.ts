// ชิ้นส่วน UI ที่ใช้ซ้ำทุกหน้า ไม่รู้จักกติกาเกม
import { t } from '../i18n/index.ts';
import { h } from './dom.ts';
import { icon, type IconName } from './icons.ts';

type Children = Parameters<typeof h>[2][];

interface ButtonOptions {
  label: string;
  icon?: IconName;
  variant?: 'primary' | 'secondary' | 'ghost';
  disabled?: boolean;
  className?: string;
  tip?: string;
  /** ปุ่มนี้คือสิ่งที่ Esc กด */
  esc?: boolean;
  /** คืน promise = ปุ่มหมุนรอจนเสร็จ */
  onClick(): unknown;
}

export function button(o: ButtonOptions): HTMLButtonElement {
  const b = h('button', { type: 'button', className: `btn ${o.variant ?? 'secondary'} ${o.className ?? ''}`, disabled: !!o.disabled }, o.icon && icon(o.icon), h('span', { textContent: o.label }));
  if (o.tip) b.dataset.tip = o.tip;
  if (o.esc) b.dataset.esc = '';
  b.onclick = async () => {
    const result = o.onClick();
    if (!(result instanceof Promise)) return;
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    try {
      await result;
    } finally {
      b.disabled = false;
      b.removeAttribute('aria-busy');
    }
  };
  return b;
}

export function iconButton(name: IconName, label: string, onClick: () => void, className = ''): HTMLButtonElement {
  const b = h('button', { type: 'button', className: `icon-btn ${className}`, onclick: onClick }, icon(name));
  b.setAttribute('aria-label', label);
  b.dataset.tip = label;
  return b;
}

let ids = 0;

export function field(o: { label: string; value?: string; placeholder?: string; maxLength?: number; readOnly?: boolean; className?: string; clean?(value: string): string; onEnter?(): void }, ...extra: Children) {
  const id = `f${++ids}`;
  const input = h('input', { id, value: o.value ?? '', placeholder: o.placeholder ?? '', readOnly: !!o.readOnly, autocomplete: 'off', spellcheck: false });
  if (o.maxLength) input.maxLength = o.maxLength;
  const error = h('p', { className: 'field-error', id: `${id}e`, hidden: true });
  error.setAttribute('role', 'alert');
  input.setAttribute('aria-describedby', error.id);
  const root = h('div', { className: `field ${o.className ?? ''}` }, h('label', { htmlFor: id, textContent: o.label }), h('div', { className: 'field-row' }, input, ...extra), error);
  const setError = (text?: string) => {
    error.textContent = text ?? '';
    error.hidden = !text;
    input.setAttribute('aria-invalid', String(!!text));
  };
  input.oninput = () => {
    if (o.clean) input.value = o.clean(input.value);
    setError();
  };
  input.onfocus = () => o.readOnly && input.select();
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) o.onEnter?.();
  };
  return { root, input, setError };
}

/** แถวตั้งค่า: ชื่อซ้าย ตัวควบคุมขวา */
export function setting(label: string, control: Node, tip?: string) {
  return h('div', { className: 'setting' }, h('span', { className: 'setting-label' }, label, tip && hint(tip)), control);
}

export function hint(text: string) {
  const b = h('button', { type: 'button', className: 'hint-btn' }, icon('info'));
  b.dataset.tip = text;
  b.setAttribute('aria-label', text);
  return b;
}

export function slider(o: { label: string; min: number; max: number; step: number; value: number; format(value: number): string; onInput(value: number): void; tip?: string }) {
  const input = h('input', { type: 'range', min: String(o.min), max: String(o.max), step: String(o.step), value: String(o.value) });
  input.setAttribute('aria-label', o.label);
  const out = h('output');
  const paint = () => {
    const value = Number(input.value);
    out.textContent = o.format(value);
    input.setAttribute('aria-valuetext', out.textContent);
    input.style.setProperty('--fill', `${((value - o.min) / (o.max - o.min)) * 100}%`);
  };
  input.oninput = () => {
    paint();
    o.onInput(Number(input.value));
  };
  paint();
  return setting(o.label, h('div', { className: 'slider' }, input, out), o.tip);
}

/** onChange คืนค่าจริงหลังเปลี่ยนได้ เช่น ขอสิทธิ์แล้วโดนปฏิเสธ */
export function toggle(o: { label: string; value: boolean; disabled?: boolean; tip?: string; onChange(value: boolean): void | Promise<boolean> }) {
  const b = h('button', { type: 'button', className: 'switch', disabled: !!o.disabled }, h('i'));
  const paint = (on: boolean) => b.setAttribute('aria-checked', String(on));
  b.setAttribute('role', 'switch');
  b.setAttribute('aria-label', o.label);
  paint(o.value);
  b.onclick = async () => {
    const wanted = b.getAttribute('aria-checked') !== 'true';
    paint(wanted);
    b.removeAttribute('aria-invalid');
    const result = o.onChange(wanted);
    if (!result) return;
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    const actual = await result;
    b.disabled = false;
    b.removeAttribute('aria-busy');
    paint(actual);
    if (actual !== wanted) b.setAttribute('aria-invalid', 'true');
  };
  return setting(o.label, b, o.tip);
}

export function choice<T>(o: { label: string; options: { value: T; label: string }[]; value: T; tip?: string; onChange(value: T): void }) {
  let at = Math.max(0, o.options.findIndex((x) => x.value === o.value));
  const text = h('span', { className: 'choice-value' });
  text.setAttribute('aria-live', 'polite');
  const step = (by: number) => {
    at = (at + by + o.options.length) % o.options.length;
    text.textContent = o.options[at].label;
    o.onChange(o.options[at].value);
  };
  text.textContent = o.options[at].label;
  const arrow = (name: 'back' | 'next', by: number) => {
    const b = h('button', { type: 'button', className: 'icon-btn', onclick: () => step(by) }, icon(name));
    b.setAttribute('aria-label', `${o.label}: ${t(name === 'back' ? 'prev' : 'next')}`);
    return b;
  };
  return setting(o.label, h('div', { className: 'choice' }, arrow('back', -1), text, arrow('next', 1)), o.tip);
}

export function tabs<K extends string>(items: { id: K; label: string; icon: IconName }[], active: K, onSelect: (id: K) => void) {
  const list = h('div', { className: 'tabs' }, ...items.map((item) => {
    const b = h('button', { type: 'button', className: 'tab', onclick: () => item.id !== active && onSelect(item.id) }, icon(item.icon), h('span', { textContent: item.label }));
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(item.id === active));
    b.tabIndex = item.id === active ? 0 : -1;
    return b;
  }));
  list.setAttribute('role', 'tablist');
  list.onkeydown = (e) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!by) return;
    const at = items.findIndex((i) => i.id === active);
    onSelect(items[(at + by + items.length) % items.length].id);
    document.querySelector<HTMLElement>('.tab[aria-selected=true]')?.focus();
  };
  return list;
}

export function progress(label: string) {
  const bar = h('i');
  const root = h('div', { className: 'progress' }, bar);
  root.setAttribute('role', 'progressbar');
  root.setAttribute('aria-label', label);
  return {
    root,
    /** 0..1 */
    set(value: number, state: '' | 'warn' | 'danger' = '') {
      bar.style.transform = `scaleX(${Math.max(0, Math.min(1, value))})`;
      root.dataset.state = state;
      root.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    },
  };
}

export const spinner = () => h('div', { className: 'spinner' }, h('i'), h('i'), h('i'));

/** ที่นั่งในล็อบบี้ ไม่มีชื่อ = ที่ว่าง */
export function playerCard(o: { name?: string; you?: boolean; host?: boolean; ready?: boolean }) {
  if (o.name === undefined) return h('li', { className: 'player empty' }, icon('user'), h('span', { className: 'player-name', textContent: t('waitingSlot') }));
  return h('li', { className: `player ${o.you ? 'you' : ''}` },
    icon(o.host ? 'crown' : 'user'),
    h('span', { className: 'player-name', textContent: o.name }),
    o.you && h('span', { className: 'tag', textContent: t('you') }),
    o.host && h('span', { className: 'tag gold', textContent: t('host') }),
    o.ready !== undefined && !o.host && h('span', { className: `tag ${o.ready ? 'ok' : 'dim'}`, textContent: t(o.ready ? 'ready' : 'notReady') }),
  );
}

/** สรุปห้อง: ภาพแมปกับข้อมูลเป็นคู่ */
export function roomCard(facts: [string, string][]) {
  return h('div', { className: 'room-card' },
    h('img', { src: '/assets/bg/compound.webp', alt: '', width: 1672, height: 941 }),
    h('dl', {}, ...facts.flatMap(([k, v]) => [h('dt', { textContent: k }), h('dd', { textContent: v })])),
  );
}
