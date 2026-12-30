import type { Snapshot } from '@game/shared/snapshot.ts';
import { t } from '../i18n/index.ts';
import { isTouch } from '../settings.ts';
import { h } from './dom.ts';

export interface HudState {
  locked: boolean;
  watching?: string;
  mic: number | null; // 0..1 หรือ null เมื่อไม่ใช้ไมค์
  canPick: 'rifle' | 'med' | null;
}

export function createHud(root: HTMLElement, actions: { findRoom(): void; menu(): void }) {
  const crosshair = h('div', { className: 'crosshair' });
  const top = h('div', { className: 'top' });
  const status = h('div', { className: 'status' });
  const noiseBar = h('i');
  const noise = h('div', { className: 'noise' }, h('span'), h('b', {}, noiseBar));
  const prompt = h('div', { className: 'prompt' });
  const hint = h('div', { className: 'hint' });
  const hurt = h('div', { className: 'hurt' });
  const menu = h('button', { className: 'menu', textContent: '☰', onclick: actions.menu });
  const newRoom = h('button', { className: 'newroom', textContent: t('findRoom'), onclick: actions.findRoom, hidden: true });
  root.replaceChildren(hurt, crosshair, top, status, noise, prompt, hint, menu, newRoom);
  root.hidden = false;

  const pulse = (element: HTMLElement, name: string) => {
    element.classList.add(name);
    setTimeout(() => element.classList.remove(name), 150);
  };

  return {
    flashHit: () => pulse(crosshair, 'hit'),
    flashHurt: () => pulse(hurt, 'on'),
    update(s: Snapshot, state: HudState) {
      const me = s.self;
      const time = `${Math.floor(s.secondsLeft / 60)}:${String(s.secondsLeft % 60).padStart(2, '0')}`;
      top.textContent = `${t('alive', { count: s.aliveCount })} · ${s.secondsLeft > 0 ? time : t('overtime')}`;
      const ammo = me.reloading ? t('reloading') : me.rifle ? `${me.ammo}/${me.reserve}` : `${me.ammo}/∞`;
      status.textContent = me.alive
        ? [
            `${t('hp')} ${me.hp}`,
            `${t(me.rifle ? 'rifle' : 'pistol')} ${ammo}`,
            `${t('stamina')} ${Math.round(me.stamina * 100)}%`,
            me.healing ? t('healing') : me.hasMed ? t(isTouch ? 'med' : 'medReady') : '',
          ].filter(Boolean).join(' · ')
        : '';
      noise.hidden = !me.alive;
      noise.firstElementChild!.textContent = t(state.mic === null ? 'noise' : 'voiceLevel');
      const level = state.mic ?? me.noise / 100;
      noiseBar.style.width = `${Math.round(level * 100)}%`;
      noiseBar.className = level > 0.85 ? 'danger' : '';
      prompt.textContent = me.alive && state.canPick && !isTouch ? t('pickPrompt', { item: t(state.canPick) }) : '';
      hint.textContent = me.alive
        ? state.locked || isTouch ? '' : `${t('clickToPlay')} — ${t('controls')}`
        : `${t('dead')}${state.watching ? ` · ${t('spectating', { name: state.watching })}` : ''}`;
      crosshair.hidden = !me.alive;
      newRoom.hidden = me.alive;
    },
    dispose() {
      root.replaceChildren();
      root.hidden = true;
    },
  };
}
