import { room as cfg } from '@game/shared/config.ts';
import type { LobbyMessage, ResultMessage } from '@game/shared/messages.ts';
import type { Join } from '../net/connection.ts';
import { noise } from '@game/shared/config.ts';
import { applyVolume, unlockAudio } from '../audio/engine.ts';
import { calibrate, loudThreshold, micDb, micLevel, micOn, startMic, stopMic } from '../audio/mic.ts';
import { saveSettings, settings } from '../settings.ts';
import { getLang, setLang, t, type Key } from '../i18n/index.ts';
import { h } from '../ui/dom.ts';

const root = () => document.querySelector<HTMLElement>('#screen')!;
const show = (...children: Parameters<typeof h>[2][]) => root().replaceChildren(h('div', { className: 'panel' }, ...children));
export const hideScreen = () => root().replaceChildren();
export const showNotice = (key: Key) => show(h('p', { textContent: t(key) }));

export function showMenu(play: (join: Join, name: string) => void, error?: Key) {
  const invited = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
  const name = h('input', { placeholder: t('name'), maxLength: cfg.nameMax, value: localStorage.getItem('name') ?? '' });
  const code = h('input', { placeholder: t('roomCode'), maxLength: cfg.codeLength, value: invited });
  const go = (join: Join) => {
    const value = name.value.trim();
    if ([...value].length < cfg.nameMin) return showMenu(play, 'error.invalid_name');
    localStorage.setItem('name', value);
    unlockAudio(); // ต้องอยู่ในจังหวะที่ผู้เล่นกด
    if (settings.mic === 'ask') return showMic(() => play(join, value));
    if (settings.mic === 'on') void startMic(); // ปฏิเสธก็เล่นต่อได้
    play(join, value);
  };
  const joinCode = () => code.value.trim() && go({ kind: 'code', code: code.value.trim().toUpperCase() });
  show(
    h('h1', { textContent: t('title') }),
    h('p', { textContent: t('tagline') }),
    error && h('p', { className: 'error', textContent: t(error) }),
    name,
    !invited && h('button', { textContent: t('quickMatch'), onclick: () => go({ kind: 'quick' }) }),
    !invited && h('button', { textContent: t('createRoom'), onclick: () => go({ kind: 'create' }) }),
    !invited && h('button', { textContent: t('testBots'), onclick: () => go({ kind: 'bots' }) }),
    h('div', { className: 'row' }, code, h('button', { textContent: t('joinRoom'), onclick: joinCode })),
    h('button', { textContent: t('settings'), onclick: () => showSettings({ close: () => showMenu(play) }) }),
    h('button', {
      textContent: getLang() === 'th' ? 'English' : 'ภาษาไทย',
      onclick: () => {
        setLang(getLang() === 'th' ? 'en' : 'th');
        showMenu(play);
      },
    }),
    h('p', { className: 'small', textContent: t('warning') }),
  );
}

/** ขอไมค์และปรับระดับ ข้ามได้ (F6) */
export function showMic(done: () => void) {
  const skip = h('button', {
    textContent: t('mic.skip'),
    onclick: () => {
      stopMic();
      saveSettings({ mic: 'off' });
      done();
    },
  });
  const allow = h('button', {
    textContent: t('mic.allow'),
    onclick: async () => {
      unlockAudio();
      allow.disabled = true;
      if (await startMic()) return measure();
      show(h('p', { textContent: t('mic.denied') }), skip);
    },
  });
  const measure = async () => {
    const text = h('p');
    show(h('h2', { textContent: t('mic.title') }), text);
    await calibrate((left) => (text.textContent = t('mic.speak', { count: left })));
    saveSettings({ mic: 'on' });
    test();
  };
  const test = () => {
    const bar = h('i');
    const verdict = h('p');
    let heard = 0;
    show(
      h('h2', { textContent: t('mic.title') }),
      h('p', { textContent: t('mic.test') }),
      h('div', { className: 'meter' }, bar),
      verdict,
      h('button', { textContent: t('mic.done'), onclick: finish }),
      h('button', { textContent: t('mic.again'), onclick: () => { clearInterval(timer); void measure(); } }),
    );
    const timer = setInterval(() => {
      if (!bar.isConnected || !micOn()) return clearInterval(timer);
      bar.style.width = `${micLevel() * 100}%`;
      heard = micDb() > loudThreshold() ? heard + noise.micSampleMs : 0;
      if (heard >= noise.micHoldMs) verdict.textContent = t('mic.loud');
    }, noise.micSampleMs);
    function finish() {
      clearInterval(timer);
      done();
    }
  };
  show(h('h2', { textContent: t('mic.title') }), h('p', { textContent: t('mic.why') }), h('p', { className: 'small', textContent: t('mic.privacy') }), allow, skip);
}

// เสียงแชทปรับดังเบาได้ แต่ปิดเงียบไม่ได้ (เจ้าของเกมกำหนด)
const MIN_VOICE = 0.1;
const FPS_CHOICES = [30, 60, 0];

export interface InGame {
  players: { id: number; name: string }[];
  volumes: Map<number, number>;
  leave(): void;
}

/** หน้าตั้งค่า ใช้ทั้งจากเมนูและระหว่างเล่น */
export function showSettings({ close, game }: { close(): void; game?: InGame }) {
  const redraw = () => showSettings({ close, game });
  const slider = (key: 'sensitivity' | 'volume' | 'voiceVolume', min: number, max: number) => {
    const input = h('input', { type: 'range', min: String(min), max: String(max), step: '0.05', value: String(settings[key]) });
    input.oninput = () => {
      saveSettings({ [key]: Number(input.value) });
      applyVolume();
    };
    return h('label', {}, t(`set.${key}`), input);
  };
  show(
    h('h2', { textContent: t('settings') }),
    slider('sensitivity', 0.1, 3),
    slider('volume', 0, 1),
    slider('voiceVolume', MIN_VOICE, 2),
    h('button', {
      textContent: settings.fps > 0 ? t('set.fps', { count: settings.fps }) : t('set.fpsScreen'),
      onclick: () => {
        saveSettings({ fps: FPS_CHOICES[(FPS_CHOICES.indexOf(settings.fps) + 1) % FPS_CHOICES.length] });
        redraw();
      },
    }),
    !game && h('button', {
      textContent: t(settings.quality === 'high' ? 'set.high' : 'set.low'),
      onclick: () => {
        saveSettings({ quality: settings.quality === 'high' ? 'low' : 'high' });
        redraw();
      },
    }),
    h('button', {
      textContent: t(micOn() || (!game && settings.mic === 'on') ? 'set.micOff' : 'set.micOn'),
      onclick: () => {
        if (micOn() || (!game && settings.mic === 'on')) {
          stopMic();
          saveSettings({ mic: 'off' });
          redraw();
        } else showMic(redraw);
      },
    }),
    game && h('div', { className: 'players' }, ...game.players.map((p) => {
      const input = h('input', { type: 'range', min: String(MIN_VOICE), max: '2', step: '0.05', value: String(game.volumes.get(p.id) ?? 1) });
      input.oninput = () => game.volumes.set(p.id, Number(input.value));
      return h('label', {}, p.name, input);
    })),
    h('button', { textContent: t('close'), onclick: close }),
    game && h('button', { textContent: t('leave'), onclick: game.leave }),
  );
}

export function showLobby(lobby: LobbyMessage, actions: { start(): void; leave(): void }) {
  const link = `${location.origin}${location.pathname}?room=${lobby.code}`;
  const isHost = lobby.yourId === lobby.hostId;
  const status =
    lobby.phase === 'COUNTDOWN' ? t('startingIn', { count: lobby.countdownSec })
    : !lobby.isPrivate ? t('waitingPlayers', { count: cfg.minPublic })
    : lobby.players.length < cfg.minPrivate ? t('needPlayers', { count: cfg.minPrivate })
    : isHost ? '' : t('waitingHost');
  const copy = h('button', {
    textContent: t('copyLink'),
    // clipboard ใช้ได้เฉพาะ https/localhost ที่อื่นให้คัดลอกจากกล่องเอง
    onclick: () => navigator.clipboard?.writeText(link).then(() => (copy.textContent = t('copied'))),
  });
  show(
    h('h2', { textContent: t('lobby') }),
    h('div', { className: 'code', textContent: lobby.code }),
    h('input', { value: link, readOnly: true }),
    copy,
    h('ul', {}, ...lobby.players.map((p) => {
      const tags = [p.id === lobby.yourId && t('you'), lobby.isPrivate && p.id === lobby.hostId && t('host')].filter(Boolean).join(', ');
      return h('li', { textContent: tags ? `${p.name} (${tags})` : p.name });
    })),
    h('p', { textContent: status }),
    lobby.isPrivate && isHost && h('button', { textContent: t('start'), disabled: lobby.players.length < cfg.minPrivate, onclick: actions.start }),
    h('button', { textContent: t('leave'), onclick: actions.leave }),
  );
}

export function showResult(result: ResultMessage, actions: { again(): void; leave(): void }) {
  const winner = result.stats.find((s) => s.id === result.winner);
  show(
    h('h2', { textContent: winner ? t('winner', { name: winner.name }) : t('draw') }),
    h('table', {},
      h('tr', {}, h('th', { textContent: t('player') }), h('th', { textContent: t('kills') }), h('th', { textContent: t('survived') })),
      ...result.stats.map((s) => h('tr', {}, h('td', { textContent: s.name }), h('td', { textContent: String(s.kills) }), h('td', { textContent: String(s.survivedSec) }))),
    ),
    h('button', { textContent: t('playAgain'), onclick: actions.again }),
    h('button', { textContent: t('leave'), onclick: actions.leave }),
  );
}
