// หน้าก่อนเลือกห้อง: หน้าแรก วิธีเล่น ใส่ชื่อ และออกเกม
import { version } from '../../package.json';
import { combat, items, match, room as cfg } from '@game/shared/config.ts';
import { getLang, setLang, t, type Key, type Lang } from '../i18n/index.ts';
import { audio, unlockAudio } from '../audio/engine.ts';
import { stopMic } from '../audio/mic.ts';
import { saveSettings, settings } from '../settings.ts';
import { button, field } from '../ui/components.ts';
import { h } from '../ui/dom.ts';
import { icon, type IconName } from '../ui/icons.ts';
import { confirm } from '../ui/overlay.ts';
import { controlsList } from './settingsScreen.ts';
import { createMicPanel } from './micPanel.ts';
import { showScreen } from './shell.ts';

const logo = () => h('img', { className: 'logo', src: '/assets/logo.webp', alt: t('title'), width: 764, height: 292 });

export function langPicker(redraw: () => void) {
  const pick = (lang: Lang, label: string, name: string) => {
    const b = h('button', { type: 'button', textContent: label, onclick: () => (setLang(lang), redraw()) });
    b.setAttribute('aria-pressed', String(getLang() === lang));
    b.setAttribute('aria-label', name);
    return b;
  };
  const root = h('div', { className: 'lang' }, icon('globe'), pick('th', 'TH', 'ภาษาไทย'), pick('en', 'EN', 'English'));
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', t('set.lang'));
  return root;
}

export function showMain(actions: { invited: string; play(): void; settings(): void }) {
  const redraw = () => showMain(actions);
  showScreen({
    name: 'main',
    bg: 'forest-house',
    body: [
      h('div', { className: 'brand' }, logo(), h('p', { className: 'tagline', textContent: t('tagline') })),
      h('nav', { className: 'menu' },
        button({ label: actions.invited ? t('joinInvite', { code: actions.invited }) : t('play'), icon: 'play', variant: 'primary', onClick: actions.play }),
        button({ label: t('settings'), icon: 'gear', variant: 'ghost', onClick: actions.settings }),
        button({ label: t('howTo'), icon: 'book', variant: 'ghost', onClick: () => showHowTo(redraw) }),
        button({ label: t('quit'), icon: 'exit', variant: 'ghost', onClick: () => confirm(t('quit'), t('quitAsk'), t('quit'), () => showExit(redraw)) }),
      ),
      h('p', { className: 'warning' }, icon('warn'), h('span', { textContent: t('warning') })),
    ],
    footer: [langPicker(redraw), h('span', { className: 'version', textContent: `v${version}` })],
  });
}

/** เว็บปิดแท็บเองได้เฉพาะบางกรณี ถ้าไม่ได้ต้องปล่อยไมค์และเสียงให้จริงแล้วบอกผู้เล่น */
function showExit(back: () => void) {
  stopMic();
  void audio.suspend();
  window.close();
  showScreen({
    name: 'exit',
    bg: 'gate',
    body: [logo(), h('p', { textContent: t('exitDone') }), button({ label: t('exitBack'), icon: 'back', esc: true, onClick: () => (unlockAudio(), back()) })],
  });
}

function showHowTo(back: () => void) {
  const card = (symbol: IconName, title: Key, text: Key, values = {}) =>
    h('article', { className: 'how' }, icon(symbol), h('h2', { textContent: t(title) }), h('p', { textContent: t(text, values) }));
  showScreen({
    name: 'howto',
    bg: 'gate',
    title: t('howTo'),
    back: { onClick: back },
    body: [
      h('div', { className: 'how-grid' },
        card('crown', 'how.goal', 'how.goalText', { count: cfg.maxPlayers, min: match.durationSec / 60 }),
        card('mic', 'how.noise', 'how.noiseText'),
        card('eye', 'how.beast', 'how.beastText'),
        card('flashlight', 'how.dark', 'how.darkText'),
        card('rifle', 'how.items', 'how.itemsText', { rifles: items.rifleCount, smgs: items.smgCount, meds: items.medCount, heal: items.medHeal, hp: combat.maxHp }),
        card('target', 'how.reveal', 'how.revealText', { min: match.quietBeforeRevealSec / 60 }),
      ),
      h('h2', { className: 'sub', textContent: t('set.controls') }),
      controlsList(),
    ],
  });
}

/** ใส่ชื่อและตั้งค่าไมค์ก่อนเล่น */
export function showEntry(actions: { back(): void; done(name: string): void }) {
  const save = () => {
    const value = name.input.value.trim();
    const length = [...value].length;
    if (length < cfg.nameMin || length > cfg.nameMax) {
      name.setError(t('error.invalid_name'));
      name.input.focus();
      return false;
    }
    localStorage.setItem('name', value);
    return true;
  };
  const next = () => save() && actions.done(name.input.value.trim());
  const name = field({ label: t('name'), value: localStorage.getItem('name') ?? '', placeholder: t('namePlaceholder'), maxLength: cfg.nameMax, onEnter: () => !go.disabled && next() });
  const go = button({ label: t('continue'), variant: 'primary', disabled: true, onClick: next });
  const skip = button({
    label: t('mic.skip'), icon: 'micOff',
    onClick: () => {
      if (!save()) return;
      stopMic();
      saveSettings({ mic: 'off' });
      actions.done(name.input.value.trim());
    },
  });
  const mic = createMicPanel((state) => {
    go.disabled = state !== 'on';
    skip.hidden = state === 'on';
  });
  showScreen({
    name: 'entry',
    bg: 'watchtower',
    title: t('entry'),
    back: { onClick: actions.back },
    body: [
      h('div', { className: 'entry-top' }, name.root, langPicker(() => {
        localStorage.setItem('name', name.input.value.trim());
        showEntry(actions);
      })),
      mic,
    ],
    footer: [skip, go],
  });
  if (!name.input.value && matchMedia('(pointer: fine)').matches) name.input.focus();
}

export const micIsChosen = () => settings.mic !== 'ask';
