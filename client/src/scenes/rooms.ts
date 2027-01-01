// เลือกห้อง จับคู่ สร้าง เข้าด้วยรหัส และล็อบบี้
import { room as cfg, survival, type Difficulty } from '@game/shared/config.ts';
import type { LobbyMessage } from '@game/shared/messages.ts';
import type { Join } from '../net/connection.ts';
import { play } from '../audio/engine.ts';
import { t, type Key } from '../i18n/index.ts';
import { settings } from '../settings.ts';
import { button, choice, field, iconButton, playerCard, roomCard, spinner } from '../ui/components.ts';
import { h } from '../ui/dom.ts';
import { icon, type IconName } from '../ui/icons.ts';
import { toast } from '../ui/overlay.ts';
import { showScreen } from './shell.ts';

export interface RoomActions {
  back(): void; // หน้าแรก
  modes(): void;
  profile(): void;
  create(): void;
  code(): void;
  bots(): void;
  play(join: Join): void;
}

export function showModes(name: string, a: RoomActions) {
  const mode = (symbol: IconName, title: Key, text: string, onclick: () => void, main = false) =>
    h('button', { type: 'button', className: `mode ${main ? 'main' : ''}`, onclick }, icon(symbol), h('strong', { textContent: t(title) }), h('span', { textContent: text }));
  const profile = h('button', { type: 'button', className: 'profile', onclick: a.profile }, icon('user'), h('span', { textContent: name }), icon(settings.mic === 'on' ? 'mic' : 'micOff'));
  profile.setAttribute('aria-label', t('editProfile', { name }));
  profile.dataset.tip = t('editProfileTip');
  showScreen({
    name: 'modes',
    bg: 'compound',
    title: t('chooseMode'),
    back: { onClick: a.back },
    body: [
      h('div', { className: 'modes' },
        mode('users', 'quickMatch', t('quickMatchText', { count: cfg.minPublic, sec: cfg.botFillSec }), () => a.play({ kind: 'quick' }), true),
        mode('plus', 'createRoom', t('createRoomText'), a.create),
        mode('key', 'joinRoom', t('joinRoomText'), a.code),
      ),
    ],
    footer: [button({ label: t('testBots'), icon: 'target', variant: 'ghost', onClick: a.bots }), profile],
  });
}

export function showBots(a: RoomActions) {
  const levels: Difficulty[] = ['easy', 'normal', 'nightmare'];
  let difficulty = levels.find((l) => l === localStorage.getItem('botLevel')) ?? 'normal';
  let team = localStorage.getItem('botMode') === 'survival';
  const note = h('p', { className: 'note' });
  const explain = () => (note.textContent = team ? t('bots.survivalText', { allies: survival.allies, nights: survival.nights }) : t('bots.soloText'));
  explain();
  showScreen({
    name: 'create',
    bg: 'watchtower',
    title: t('testBots'),
    back: { onClick: a.modes },
    body: [
      choice({
        label: t('bots.mode'), options: [{ value: false, label: t('bots.solo') }, { value: true, label: t('bots.survival') }], value: team,
        onChange: (on) => {
          team = on;
          localStorage.setItem('botMode', on ? 'survival' : 'solo');
          explain();
        },
      }),
      choice({
        label: t('bots.level'), options: levels.map((value) => ({ value, label: t(`bots.${value}`) })), value: difficulty,
        onChange: (level) => {
          difficulty = level;
          localStorage.setItem('botLevel', level);
        },
      }),
      note,
    ],
    footer: [button({ label: t('start'), icon: 'play', variant: 'primary', onClick: () => a.play({ kind: 'bots', difficulty, survival: team }) })],
  });
}

export function showCreate(a: RoomActions, error?: Key) {
  let maxPlayers = cfg.maxPlayers;
  const create = () => a.play({ kind: 'create', roomName: name.input.value.trim(), maxPlayers });
  const name = field({ label: t('roomName'), value: localStorage.getItem('roomName') ?? '', placeholder: t('roomNamePlaceholder'), maxLength: cfg.roomNameMax, onEnter: create });
  name.input.addEventListener('input', () => localStorage.setItem('roomName', name.input.value.trim()));
  if (error) name.setError(t(error));
  const counts = Array.from({ length: cfg.maxPlayers - cfg.minPrivate + 1 }, (_, i) => cfg.minPrivate + i);
  showScreen({
    name: 'create',
    bg: 'watchtower',
    title: t('createRoom'),
    back: { onClick: a.modes },
    body: [
      name.root,
      choice({ label: t('playerLimit'), options: counts.map((n) => ({ value: n, label: t('people', { count: n }) })), value: maxPlayers, onChange: (n) => (maxPlayers = n) }),
      roomCard([[t('map'), t('mapName')], [t('access'), t('accessPrivate')], [t('startWhen'), t('startWhenText', { count: cfg.minPrivate })]]),
      h('p', { className: 'note', textContent: t('codeAfterCreate') }),
    ],
    footer: [button({ label: t('createRoom'), icon: 'plus', variant: 'primary', onClick: create })],
  });
}

export function showJoin(a: RoomActions, value = '', error?: Key) {
  const join = () => {
    const code = input.input.value;
    if (code.length !== cfg.codeLength) {
      input.setError(t('error.invalid_code', { count: cfg.codeLength }));
      input.input.focus();
      return;
    }
    a.play({ kind: 'code', code });
  };
  const input = field({
    label: t('roomCode'), className: 'code-field', value, placeholder: '••••••',
    // วางลิงก์ชวนทั้งเส้นได้ และตัดตัวที่ไม่มีในรหัสห้อง
    clean: (raw) => {
      const link = /[?&]room=(\w+)/i.exec(raw)?.[1] ?? raw;
      return [...link.toUpperCase()].filter((c) => cfg.codeAlphabet.includes(c)).slice(0, cfg.codeLength).join('');
    },
    onEnter: join,
  });
  if (error) input.setError(t(error));
  showScreen({
    name: 'join',
    bg: 'watchtower',
    title: t('joinRoom'),
    back: { onClick: a.modes },
    body: [input.root, h('p', { className: 'note', textContent: t('joinHelp', { count: cfg.codeLength }) })],
    footer: [button({ label: t('joinRoom'), icon: 'key', variant: 'primary', onClick: join })],
  });
  if (matchMedia('(pointer: fine)').matches) input.input.focus();
}

export function showConnecting(waking: boolean, cancel: () => void) {
  showScreen({
    name: 'connecting',
    bg: 'compound',
    back: { label: t('cancel'), onClick: cancel },
    body: [spinner(), h('h1', { className: 'heading plain', textContent: t('connecting') }), waking && h('p', { textContent: t('waking') })],
  });
}

export interface LobbyActions {
  start(): void;
  ready(on: boolean): void;
  leave(): void;
}

/** หน้าจับคู่และล็อบบี้ เก็บปุ่มไว้ระหว่างอัปเดต ไม่ให้การกดหลุดเมื่อมีคนเข้าออก */
export function createLobby(a: LobbyActions) {
  let last: LobbyMessage | undefined;
  let view: 'none' | 'search' | 'room' = 'none';
  let paint: (l: LobbyMessage) => void = () => {};

  function search() {
    const count = h('strong');
    const slots = h('div', { className: 'slots' });
    showScreen({
      name: 'search',
      bg: 'compound',
      back: { label: t('cancelSearch'), onClick: a.leave },
      body: [
        h('div', { className: 'radar' }, h('i'), h('i'), h('i'), icon('users')),
        h('h1', { className: 'heading plain', textContent: t('searching') }),
        h('p', { className: 'found' }, count, h('span', { textContent: ` / ${cfg.minPublic}` })),
        slots,
        h('p', { className: 'note', textContent: t('waitingPlayers', { count: cfg.minPublic, sec: cfg.botFillSec }) }),
      ],
    });
    paint = (l) => {
      count.textContent = String(l.players.length);
      slots.replaceChildren(...Array.from({ length: cfg.minPublic }, (_, i) => h('i', { className: i < l.players.length ? 'on' : '' })));
    };
  }

  function room(first: LobbyMessage) {
    const list = h('ul', { className: 'players' });
    const count = h('span');
    const status = h('p', { className: 'lobby-status' });
    status.setAttribute('role', 'status');
    const big = h('div', { className: 'countdown' });
    const link = `${location.origin}${location.pathname}?room=${first.code}`;
    const copy = iconButton('copy', t('copyLink'), async () => {
      try {
        await navigator.clipboard.writeText(link);
        toast(t('copied'), 'ok');
      } catch {
        // clipboard ใช้ได้เฉพาะ https/localhost ที่อื่นให้คัดลอกจากกล่องเอง
        invite.input.select();
        toast(t('copyManual'), 'info');
      }
    });
    const invite = field({ label: t('inviteLink'), value: link, readOnly: true }, copy);
    let ready = false;
    const readyButton = button({ label: t('readyUp'), icon: 'check', variant: 'primary', onClick: () => a.ready(!ready) });
    const startButton = button({ label: t('start'), icon: 'play', variant: 'primary', onClick: a.start });
    showScreen({
      name: 'lobby',
      bg: 'gate',
      title: first.roomName || t('lobby'),
      back: { label: t('leaveRoom'), onClick: a.leave },
      body: [
        h('div', { className: 'lobby' },
          h('section', {},
            h('div', { className: 'lobby-count' }, icon('users'), count),
            list,
          ),
          h('aside', {},
            h('div', { className: 'code' }, h('span', { textContent: t('roomCode') }), h('strong', { textContent: first.code })),
            first.isPrivate && invite.root,
            h('p', { className: 'lobby-map' }, `${t('map')}: `, h('b', { textContent: t('mapName') })),
            big,
            status,
          ),
        ),
      ],
      footer: first.isPrivate ? [readyButton, startButton] : [],
    });
    paint = (l) => {
      const me = l.players.find((p) => p.id === l.yourId);
      const isHost = l.hostId === l.yourId;
      const enough = l.players.length >= cfg.minPrivate;
      const waiting = l.players.filter((p) => !p.ready).length;
      ready = !!me?.ready;
      count.textContent = `${l.players.length} / ${l.maxPlayers}`;
      list.replaceChildren(
        ...l.players.map((p) => playerCard({ name: p.name, you: p.id === l.yourId, host: l.isPrivate && p.id === l.hostId, ready: l.isPrivate ? p.ready : undefined })),
        ...Array.from({ length: Math.max(0, l.maxPlayers - l.players.length) }, () => playerCard({})),
      );
      readyButton.hidden = isHost;
      readyButton.querySelector('span')!.textContent = t(ready ? 'unready' : 'readyUp');
      readyButton.classList.toggle('primary', !ready);
      startButton.hidden = !isHost;
      startButton.disabled = !enough;
      const counting = l.phase === 'COUNTDOWN';
      big.hidden = !counting;
      if (counting && big.textContent !== String(l.countdownSec)) big.replaceChildren(h('span', { textContent: String(l.countdownSec) }));
      status.textContent =
        counting ? t('startingSoon')
        : !enough ? t('needPlayers', { count: cfg.minPrivate })
        : isHost ? (waiting > 0 ? t('someNotReady', { count: waiting }) : t('allReady'))
        : t('waitingHost');
    };
  }

  return {
    update(l: LobbyMessage) {
      const want = !l.isPrivate && l.phase === 'WAITING' ? 'search' : 'room';
      if (want !== view) {
        if (view === 'search') {
          play('uiFound', 0.8);
          toast(t('matchFound'), 'ok');
        }
        view = want;
        if (want === 'search') search();
        else room(l);
      }
      // แจ้งคนเข้าออกในห้อง (หน้าจับคู่เห็นจากตัวเลขอยู่แล้ว)
      if (last && want === 'room') {
        for (const p of l.players) if (!last.players.some((q) => q.id === p.id)) toast(t('joined', { name: p.name }));
        for (const p of last.players) if (!l.players.some((q) => q.id === p.id)) toast(t('left', { name: p.name }), 'warn');
      }
      last = { ...l, players: [...l.players] };
      paint(l);
    },
    tick(l: LobbyMessage) {
      paint(l);
      if (l.countdownSec <= 5 && l.countdownSec > 0) play('uiCount', 0.9);
    },
  };
}
