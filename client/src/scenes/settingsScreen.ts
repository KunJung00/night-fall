// ตั้งค่า 4 หมวด ใช้ทั้งจากเมนูและระหว่างเล่น ทุกค่ามีผลทันที
import { applyVolume, MIN_VOICE, play } from '../audio/engine.ts';
import { getLang, setLang, t, type Key, type Lang } from '../i18n/index.ts';
import { isTouch, resetSettings, saveSettings, settings } from '../settings.ts';
import { button, choice, setting, slider, tabs, toggle } from '../ui/components.ts';
import { applyBrightness, canFullscreen, isFullscreen, setFullscreen } from '../ui/display.ts';
import { h } from '../ui/dom.ts';
import { confirm } from '../ui/overlay.ts';
import { createMicPanel } from './micPanel.ts';
import { showScreen } from './shell.ts';

export type SettingsTab = 'general' | 'audio' | 'graphics' | 'controls';

export interface InGame {
  players: { id: number; name: string }[];
  volumes: Map<number, number>;
}

const percent = (v: number) => `${Math.round(v * 100)}%`;
const times = (v: number) => v.toFixed(2);

export function showSettings({ close, game, tab = 'general' }: { close(): void; game?: InGame; tab?: SettingsTab }) {
  const open = (next: SettingsTab) => showSettings({ close, game, tab: next });
  const range = (key: 'sensitivity' | 'touchSensitivity' | 'master' | 'volume' | 'voiceVolume' | 'brightness', min: number, max: number, format: (v: number) => string, tip?: Key) =>
    slider({
      label: t(`set.${key}`), min, max, step: 0.05, value: settings[key], format, tip: tip && t(tip),
      onInput(value) {
        saveSettings({ [key]: value });
        applyVolume();
        applyBrightness();
      },
    });

  const pages: Record<SettingsTab, () => (Node | false | undefined)[]> = {
    general: () => [
      choice<Lang>({
        label: t('set.lang'), options: [{ value: 'th', label: 'ไทย' }, { value: 'en', label: 'English' }], value: getLang(),
        onChange: (lang) => (setLang(lang), open('general')),
      }),
      range('sensitivity', 0.1, 3, times),
      range('touchSensitivity', 0.1, 3, times),
      button({
        label: t('set.reset'), icon: 'retry', variant: 'ghost',
        onClick: () =>
          confirm(t('set.reset'), t('set.resetAsk'), t('set.reset'), () => {
            resetSettings();
            applyVolume();
            applyBrightness();
            open('general');
          }),
      }),
    ],
    audio: () => [
      range('master', 0, 1, percent, 'set.masterTip'),
      range('volume', 0, 1, percent),
      range('voiceVolume', MIN_VOICE, 2, percent, 'set.voiceTip'),
      button({ label: t('set.testSound'), icon: 'speaker', variant: 'ghost', onClick: () => play('uiFound') }),
      createMicPanel(),
      ...(game && game.players.length > 0
        ? [
            h('h2', { className: 'sub', textContent: t('set.playerVoices') }),
            // ปรับดังเบาได้ แต่ปิดเงียบไม่ได้ (เจ้าของเกมกำหนด)
            ...game.players.map((p) => slider({ label: p.name, min: MIN_VOICE, max: 2, step: 0.05, value: game.volumes.get(p.id) ?? 1, format: percent, onInput: (v) => game.volumes.set(p.id, v) })),
          ]
        : []),
    ],
    graphics: () => [
      choice({
        label: t('set.quality'), options: [{ value: 'low' as const, label: t('set.low') }, { value: 'high' as const, label: t('set.high') }], value: settings.quality,
        tip: game && t('set.nextMatch'), onChange: (quality) => saveSettings({ quality }),
      }),
      choice({ label: t('set.resolution'), options: [0.5, 0.75, 1].map((v) => ({ value: v, label: percent(v) })), value: settings.resolution, tip: t('set.resolutionTip'), onChange: (resolution) => saveSettings({ resolution }) }),
      choice({ label: t('set.fps'), options: [30, 60, 0].map((v) => ({ value: v, label: v ? String(v) : t('set.fpsScreen') })), value: settings.fps, onChange: (fps) => saveSettings({ fps }) }),
      range('brightness', 0.85, 1.25, percent, 'set.brightnessTip'),
      canFullscreen
        ? toggle({ label: t('set.fullscreen'), value: isFullscreen(), onChange: setFullscreen })
        : setting(t('set.fullscreen'), h('span', { className: 'note', textContent: t('set.noFullscreen') })),
    ],
    controls: () => [controlsList()],
  };

  showScreen({
    name: 'settings',
    bg: game ? 'game' : 'compound',
    title: t('settings'),
    back: { onClick: close },
    body: [
      tabs([
        { id: 'general', label: t('set.general'), icon: 'gear' },
        { id: 'audio', label: t('set.audio'), icon: 'speaker' },
        { id: 'graphics', label: t('set.graphics'), icon: 'screen' },
        { id: 'controls', label: t('set.controls'), icon: 'pad' },
      ], tab, open),
      h('div', { className: 'settings-page' }, ...pages[tab]()),
    ],
  });
}

const KEYBOARD: [string, Key][] = [
  ['W A S D', 'key.move'], ['Shift', 'key.sprint'], ['C / Ctrl', 'key.crouch'], ['Space', 'key.jump'], ['R', 'key.reload'],
  ['F', 'key.light'], ['E', 'key.pickup'], ['H', 'key.heal'], ['1 / 2', 'key.swap'], ['Esc / Tab', 'key.menu'],
];
const MOUSE: [Key, Key][] = [['mouse.move', 'key.look'], ['mouse.left', 'key.fire'], ['mouse.hold', 'key.auto'], ['mouse.right', 'key.aim']];
const TOUCH: [Key, Key][] = [['touch.stick', 'key.move'], ['touch.push', 'key.sprint'], ['touch.drag', 'key.look'], ['touch.fire', 'key.fireAim'], ['touch.buttons', 'key.others']];

/** ตารางปุ่มทั้งสามแบบ แบบที่ตรงกับเครื่องนี้ขึ้นก่อน */
export function controlsList() {
  const group = (title: Key, rows: [string, Key][]) =>
    h('section', { className: 'keys' }, h('h3', { textContent: t(title) }), h('dl', {}, ...rows.map(([k, v]) => h('div', {}, h('dt', { textContent: k }), h('dd', { textContent: t(v) })))));
  const named = (rows: [Key, Key][]) => rows.map(([k, v]): [string, Key] => [t(k), v]);
  const touch = group('ctl.touch', named(TOUCH));
  const desk = [group('ctl.keyboard', KEYBOARD), group('ctl.mouse', named(MOUSE))];
  return h('div', { className: 'keys-grid' }, ...(isTouch ? [touch, ...desk] : [...desk, touch]));
}
