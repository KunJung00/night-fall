import { combat } from '@game/shared/config.ts';
import type { Snapshot } from '@game/shared/snapshot.ts';
import type { ItemKind } from '@game/shared/messages.ts';
import { modBit, modIds, statsOf } from '@game/shared/weapons.ts';
import { t } from '../i18n/index.ts';
import { isTouch } from '../settings.ts';
import { button, iconButton, progress } from './components.ts';
import { h } from './dom.ts';
import { icon, type IconName } from './icons.ts';

export interface HudState {
  locked: boolean;
  watching?: string;
  mic: number | null; // 0..1 หรือ null เมื่อไม่ใช้ไมค์
  canPick: ItemKind | null;
  gap: number; // พิกเซลจากกลางจอถึงขีดเป้า ตามการกระจายจริง
  aim: number;
}

const LOW_HP = 30;
const SUBTITLE_MS = 3500;
const MAX_SUBTITLES = 3;

export function createHud(root: HTMLElement, actions: { menu(): void; cycle(step: 1 | -1): void; toRooms(): void }) {
  // เขียน DOM เฉพาะตอนค่าเปลี่ยน เพราะ update ถูกเรียกทุกเฟรม
  const last = new Map<Element, string>();
  const text = (el: Element, value: string) => {
    if (last.get(el) === value) return;
    last.set(el, value);
    el.textContent = value;
  };
  const bar = (label: string) => {
    const p = progress(label);
    let now = '';
    return {
      root: p.root,
      set(value: number, state: '' | 'warn' | 'danger' = '') {
        const next = `${Math.round(value * 100)}${state}`;
        if (next !== now) p.set(value, state);
        now = next;
      },
    };
  };

  const hpBar = bar(t('hp'));
  const hp = h('b');
  const health = h('div', { className: 'hud-health' }, icon('heart'), hp, hpBar.root);
  const ammo = h('b');
  const reserve = h('span');
  const weaponName = h('small');
  const weapon = h('span', { className: 'weapon' });
  const gun = h('div', { className: 'hud-ammo' }, weapon, ammo, reserve, weaponName);
  const mods = h('small', { className: 'hud-mods' });
  const staminaBar = bar(t('stamina'));
  const stamina = h('div', { className: 'hud-stamina' }, icon('run'), staminaBar.root);
  const time = h('b');
  const alive = h('span');
  const top = h('div', { className: 'hud-top' }, h('div', {}, icon('clock'), time), h('div', { className: 'hud-alive' }, icon('users'), alive));
  const noiseBar = bar(t('noise'));
  const noiseLabel = h('small');
  const noiseIcon = h('span');
  const noise = h('div', { className: 'hud-noise' }, noiseLabel, noiseBar.root, noiseIcon);
  const med = h('div', { className: 'hud-slot' }, icon('med'), h('kbd', { textContent: 'H' }));
  const light = h('div', { className: 'hud-slot' }, icon('flashlight'), h('kbd', { textContent: 'F' }));
  const crosshair = h('div', { className: 'crosshair' }, h('i'), h('i'), h('i'), h('i'));
  const prompt = h('div', { className: 'hud-prompt' });
  const hint = h('div', { className: 'hud-hint' });
  const hurt = h('div', { className: 'hurt' });
  const low = h('div', { className: 'low-hp' });
  const playing = h('div', { className: 'hud-play' }, low, crosshair, h('div', { className: 'hud-left' }, health, gun, mods), stamina, noise, h('div', { className: 'hud-slots' }, med, light), prompt, hint);

  const watched = h('strong');
  const spectator = h('div', { className: 'hud-watch' },
    h('p', {}, icon('eye'), h('span', { textContent: t('spectatorMode') })),
    h('div', {}, iconButton('back', t('prevPlayer'), () => actions.cycle(-1)), watched, iconButton('next', t('nextPlayer'), () => actions.cycle(1))),
    button({ label: t('toRooms'), icon: 'exit', onClick: actions.toRooms }),
  );
  const subtitles = h('div', { className: 'hud-speech' });
  const menu = iconButton('menu', t('menu'), actions.menu, 'hud-menu');
  root.replaceChildren(hurt, playing, top, spectator, subtitles, menu);
  root.hidden = false;
  root.classList.remove('covered');

  const pulse = (element: HTMLElement, name: string) => {
    element.classList.add(name);
    setTimeout(() => element.classList.remove(name), 150);
  };
  let shownWeapon: IconName | undefined;
  let shownMic: IconName | undefined;
  let shownGap = -1;
  let shownMods = -1;
  let night: { label: string; danger: boolean } | undefined; // โหมดเอาชีวิตรอดนับคืนแทนเวลา

  return {
    flashHit: () => pulse(crosshair, 'hit'),
    flashHurt: () => pulse(hurt, 'on'),
    night: (label: string, danger: boolean) => void (night = { label, danger }),
    /** คำพูดของบอท ลูกศรบอกทิศของเสียง (-1 ซ้าย .. 1 ขวา) */
    subtitle(name: string, line: string, side: number, yell: boolean) {
      const row = h('p', { className: yell ? 'yell' : '' }, h('b', { textContent: `${side < -0.25 ? '◀ ' : ''}${name}:` }), ` ${line}${side > 0.25 ? ' ▶' : ''}`);
      subtitles.append(row);
      if (subtitles.children.length > MAX_SUBTITLES) subtitles.firstElementChild!.remove();
      setTimeout(() => row.remove(), SUBTITLE_MS);
    },
    /** ซ่อนใต้เมนูหรือหน้าตาย */
    cover: (on: boolean) => root.classList.toggle('covered', on),
    update(s: Snapshot, state: HudState) {
      const me = s.self;
      const overtime = s.secondsLeft <= 0;
      text(time, night ? night.label : overtime ? t('overtime') : `${String(Math.floor(s.secondsLeft / 60)).padStart(2, '0')}:${String(s.secondsLeft % 60).padStart(2, '0')}`);
      top.classList.toggle('urgent', night ? night.danger : s.secondsLeft <= 60);
      text(alive, t('alive', { count: s.aliveCount }));
      playing.hidden = !me.alive;
      spectator.hidden = me.alive;
      if (!me.alive) return text(watched, state.watching ?? t('noOneToWatch'));

      text(hp, String(me.hp));
      hpBar.set(me.hp / combat.maxHp, me.hp <= LOW_HP ? 'danger' : '');
      low.classList.toggle('on', me.hp <= LOW_HP);
      const name = me.weapon;
      const gap = Math.round(state.gap);
      if (gap !== shownGap) crosshair.style.setProperty('--gap', `${(shownGap = gap)}px`);
      crosshair.classList.toggle('ads', state.aim > 0.6);
      if (me.mods !== shownMods) {
        shownMods = me.mods;
        text(mods, modIds.filter((id) => me.mods & modBit(id)).map((id) => t(id)).join(' · '));
      }
      if (shownWeapon !== name) weapon.replaceChildren(icon((shownWeapon = name)));
      text(ammo, String(me.ammo));
      text(reserve, `/ ${name === 'pistol' ? '∞' : me.reserve}`);
      text(weaponName, me.reloading ? t('reloading') : t(name));
      gun.classList.toggle('empty', me.ammo <= statsOf(name, me.mods).mag * 0.25);
      gun.classList.toggle('busy', me.reloading);
      staminaBar.set(me.stamina, me.exhausted ? 'danger' : '');
      stamina.classList.toggle('full', me.stamina >= 0.999);
      const level = state.mic ?? me.noise / 100;
      noiseBar.set(level, level > 0.85 ? 'danger' : level > 0.6 ? 'warn' : '');
      text(noiseLabel, t(state.mic === null ? 'noise' : 'voiceLevel'));
      const mic: IconName = state.mic === null ? 'speaker' : 'mic';
      if (shownMic !== mic) noiseIcon.replaceChildren(icon((shownMic = mic)));
      light.classList.toggle('on', me.flashlight);
      med.hidden = !me.hasMed;
      med.classList.toggle('on', me.healing);
      text(prompt,
        me.healing ? t('healing')
        : isTouch ? ''
        : state.canPick ? t('pickPrompt', { item: t(state.canPick) })
        : me.ammo === 0 && !me.reloading && (name === 'pistol' || me.reserve > 0) ? t('reloadPrompt')
        : me.hasMed && me.hp <= LOW_HP ? t('healPrompt')
        : '');
      text(hint, state.locked || isTouch ? '' : t('clickToPlay'));
    },
    dispose() {
      root.replaceChildren();
      root.hidden = true;
    },
  };
}
