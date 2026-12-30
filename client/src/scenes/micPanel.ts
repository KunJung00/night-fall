// เปิดไมค์ ปรับระดับ และทดสอบ ใช้ทั้งหน้าใส่ชื่อและหน้าตั้งค่า (F6)
import { noise } from '@game/shared/config.ts';
import { unlockAudio } from '../audio/engine.ts';
import { calibrate, loudThreshold, micDb, micLevel, micOn, startMic, stopMic } from '../audio/mic.ts';
import { t } from '../i18n/index.ts';
import { saveSettings, settings } from '../settings.ts';
import { button, progress, slider, toggle } from '../ui/components.ts';
import { h } from '../ui/dom.ts';
import { toast } from '../ui/overlay.ts';

export function createMicPanel(onChange: (state: 'busy' | 'on' | 'off') => void = () => {}) {
  const detail = h('div', { className: 'mic-detail' });
  const note = (key: Parameters<typeof t>[0], className = 'note') => h('p', { className, textContent: t(key) });

  async function turnOn(): Promise<boolean> {
    unlockAudio();
    onChange('busy');
    detail.replaceChildren(note('mic.asking'));
    if (!(await startMic())) {
      detail.replaceChildren(note('mic.denied', 'note error'));
      toast(t('mic.deniedShort'), 'error');
      onChange('off');
      return false;
    }
    saveSettings({ mic: 'on' });
    if (settings.micBaselineDb === null) await measure();
    else live();
    return micOn();
  }

  async function measure() {
    onChange('busy');
    const text = h('p', { className: 'mic-speak' });
    const { bar, stop } = meter();
    detail.replaceChildren(text, bar);
    await calibrate((left) => (text.textContent = t('mic.speak', { count: left })));
    stop();
    // ปิดไมค์หรือออกจากหน้าไประหว่างวัด
    if (micOn() && detail.isConnected) live();
  }

  function meter(onLoud?: () => void) {
    const p = progress(t('voiceLevel'));
    p.root.classList.add('meter');
    let heard = 0;
    const timer = setInterval(() => {
      if (!micOn() || (!p.root.isConnected && heard !== 0)) return clearInterval(timer);
      const level = micLevel();
      p.set(level, level >= 1 ? 'danger' : level > 0.85 ? 'warn' : '');
      heard = micDb() > loudThreshold() ? heard + noise.micSampleMs : 0;
      if (heard >= noise.micHoldMs) onLoud?.();
    }, noise.micSampleMs);
    return { bar: p.root, stop: () => clearInterval(timer) };
  }

  function live() {
    const verdict = note('mic.test');
    const { bar, stop } = meter(() => {
      verdict.textContent = t('mic.loud');
      verdict.className = 'note loud';
    });
    detail.replaceChildren(
      bar,
      verdict,
      slider({
        label: t('mic.sensitivity'), tip: t('mic.sensitivityTip'), min: -6, max: 6, step: 1, value: settings.micSensitivity,
        format: (v) => (v > 0 ? `+${v}` : String(v)),
        onInput: (v) => saveSettings({ micSensitivity: v }),
      }),
      button({ label: t('mic.again'), icon: 'retry', variant: 'ghost', onClick: () => { stop(); return measure(); } }),
    );
    onChange('on');
  }

  function off() {
    detail.replaceChildren(note('mic.why'), note('mic.privacy', 'note dim'));
    onChange('off');
  }

  const root = h('section', { className: 'mic-panel' },
    toggle({
      label: t('mic.title'),
      value: micOn() || settings.mic === 'on',
      onChange(on) {
        if (on) return turnOn();
        stopMic();
        saveSettings({ mic: 'off' });
        off();
      },
    }),
    detail,
  );
  if (micOn()) live();
  else if (settings.mic === 'on') {
    // เคยอนุญาตไว้: รอให้ผู้เล่นกดก่อนเปิดไมค์จริง
    detail.replaceChildren(note('mic.saved'), button({ label: t('mic.check'), icon: 'mic', onClick: turnOn }));
    onChange('on');
  } else off();
  return root;
}
