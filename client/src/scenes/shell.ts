// โครงหน้าจอ: ฉากหลัง หมอก หัวเรื่อง และการเปลี่ยนหน้า
import { play } from '../audio/engine.ts';
import { t } from '../i18n/index.ts';
import { watchOnline } from '../net/online.ts';
import { button } from '../ui/components.ts';
import { h } from '../ui/dom.ts';

export type Backdrop = 'gate' | 'forest-house' | 'compound' | 'watchtower' | 'game' | 'death';

interface Screen {
  name: string;
  bg: Backdrop;
  title?: string;
  /** ปุ่มมุมซ้ายล่าง และเป็นปุ่มที่ Esc กด */
  back?: { label?: string; onClick(): void };
  body: (Node | string | false | undefined)[];
  footer?: (Node | false | undefined)[];
}

const root = document.querySelector<HTMLElement>('#screen')!;
const backdrops = h('div', { className: 'backdrops' });
const stage = h('main', { className: 'stage' });
const onlineText = h('span');
const onlineBadge = h('p', { className: 'online', hidden: true }, h('i'), onlineText);
root.append(backdrops, h('div', { className: 'fog' }, h('i'), h('i')), h('div', { className: 'shade' }), stage, onlineBadge);
root.hidden = true;

function setBackdrop(bg: Backdrop) {
  if (root.dataset.bg === bg) return;
  root.dataset.bg = bg;
  const old = [...backdrops.children];
  if (bg !== 'game' && bg !== 'death') {
    const layer = h('div', { className: 'backdrop' });
    layer.style.backgroundImage = `url(/assets/bg/${bg}.webp)`;
    backdrops.append(layer);
    setTimeout(() => old.forEach((o) => o.remove()), 700);
  } else old.forEach((o) => o.remove());
}

let online: number | undefined;
function paintOnline() {
  onlineBadge.hidden = online === undefined;
  if (online !== undefined) onlineText.textContent = t('online', { count: online });
}
watchOnline((count) => {
  online = count;
  paintOnline();
});

export function showScreen(s: Screen) {
  const redraw = stage.dataset.name === s.name && !root.hidden;
  setBackdrop(s.bg);
  root.hidden = false;
  stage.dataset.name = s.name;
  paintOnline(); // ภาษาอาจเพิ่งเปลี่ยน
  const foot = [s.back && button({ label: s.back.label ?? t('back'), icon: 'back', className: 'back', esc: true, onClick: s.back.onClick }), ...(s.footer ?? [])].filter((x): x is HTMLElement => !!x);
  stage.replaceChildren(
    ...[
      s.title && h('header', {}, h('h1', { className: 'heading', textContent: s.title })),
      h('div', { className: 'content' }, ...s.body),
      foot.length > 0 && h('footer', {}, ...foot),
    ].filter((x): x is HTMLElement => !!x),
  );
  if (redraw) return;
  play('uiMove', 0.35);
  stage.classList.remove('enter');
  void stage.offsetWidth; // เริ่มแอนิเมชันเข้าหน้าใหม่
  stage.classList.add('enter');
}

export function hideScreen() {
  root.hidden = true;
  delete root.dataset.bg;
  backdrops.replaceChildren();
  stage.replaceChildren();
  delete stage.dataset.name;
}

export const currentScreen = () => stage.dataset.name;

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || root.hidden || document.querySelector('dialog[open]')) return;
  const target = stage.querySelector<HTMLButtonElement>('[data-esc]');
  if (!target) return;
  e.preventDefault();
  target.click();
});
