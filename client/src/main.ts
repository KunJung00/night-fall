import type { Room } from './net/connection.ts';
import { net, room as cfg } from '@game/shared/config.ts';
import { ClientMessage, type LobbyMessage } from '@game/shared/messages.ts';
import { connect, on, type Join } from './net/connection.ts';
import { getLang, setLang, t, type Key } from './i18n/index.ts';
import type { startGame as StartGame } from './scenes/game.ts';
import { prepareSounds, unlockAudio } from './audio/engine.ts';
import { micEvents, micOn, startMic } from './audio/mic.ts';
import { prepareScares } from './horror/jumpscare.ts';
import { settings } from './settings.ts';
import { applyBrightness } from './ui/display.ts';
import { clearToasts, closeModals, hideReconnecting, showReconnecting, toast } from './ui/overlay.ts';
import { showDeath, showPause, showResult } from './scenes/matchScreens.ts';
import { micIsChosen, showEntry, showMain } from './scenes/menu.ts';
import { createLobby, showBots, showConnecting, showCreate, showJoin, showModes, type RoomActions } from './scenes/rooms.ts';
import { showSettings, type SettingsTab } from './scenes/settingsScreen.ts';
import { hideScreen } from './scenes/shell.ts';
import { matchEnded, matchStarted } from './stats.ts';

setLang(getLang());
document.title = t('title');
applyBrightness();

let room: Room | undefined;
let game: ReturnType<typeof StartGame> | undefined;
// เอนจิน 3D เป็นก้อนใหญ่สุดของเว็บ: เมนูขึ้นก่อนแล้วค่อยโหลดเบื้องหลัง
let startGame: typeof StartGame;
const loadGame = async () => {
  const { loadArt } = await import('./scenes/art.ts');
  [{ startGame }] = await Promise.all([import('./scenes/game.ts'), loadArt()]);
};
let attempt = 0; // ยกเลิกระหว่างเชื่อมต่อ: ห้องที่มาช้ากว่านี้ถูกทิ้ง
let invited = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';

function reset() {
  attempt++;
  matchEnded('quit'); // ไม่มีผลถ้ารอบจบไปแล้ว
  hideReconnecting();
  closeModals();
  game?.dispose();
  game = undefined;
  micEvents.status = undefined;
  const old = room;
  room = undefined;
  void old?.leave();
}

const savedName = () => {
  const name = (localStorage.getItem('name') ?? '').trim();
  const length = [...name].length;
  return length >= cfg.nameMin && length <= cfg.nameMax ? name : '';
};

function main() {
  reset();
  showMain({ invited, play: begin, settings: () => showSettings({ close: main }) });
}

/** กดเล่น: ครั้งแรกต้องใส่ชื่อและเลือกเรื่องไมค์ก่อน */
function begin() {
  if (!savedName() || !micIsChosen()) return showEntry({ back: main, done: proceed });
  proceed();
}

function proceed() {
  unlockAudio();
  // เคยอนุญาตไมค์ไว้: เปิดต่อเลย ถูกปฏิเสธก็เล่นต่อได้
  if (settings.mic === 'on' && !micOn()) void startMic().then((ok) => !ok && toast(t('mic.deniedShort'), 'error'));
  if (invited) return void play({ kind: 'code', code: invited });
  modes();
}

function modes() {
  reset();
  showModes(savedName(), rooms);
}

const rooms: RoomActions = {
  back: main,
  modes,
  profile: () => showEntry({ back: modes, done: proceed }),
  create: () => showCreate(rooms),
  code: () => showJoin(rooms),
  bots: () => showBots(rooms),
  play: (join) => void play(join),
};

/** ลิงก์ชวนใช้ครั้งเดียว ออกจากห้องแล้วต้องไม่วนกลับห้องเดิม */
function forgetInvite() {
  if (!invited) return;
  invited = '';
  history.replaceState(null, '', location.pathname);
}

function reason(e: unknown, join: Join): Key {
  const message = e instanceof Error ? e.message : '';
  if (message.includes('invalid_name')) return 'error.invalid_name';
  if (message.includes('already_started')) return 'error.already_started';
  if (message.includes('not found')) return 'error.not_found';
  if (message.includes('is locked')) return 'error.full';
  return join.kind === 'code' && message.includes('seat') ? 'error.full' : 'error.network';
}

async function play(join: Join) {
  reset();
  const mine = attempt;
  const cancel = () => (forgetInvite(), modes());
  showConnecting(false, cancel);
  const waking = setTimeout(() => mine === attempt && showConnecting(true, cancel), net.wakingNoticeSec * 1000);
  try {
    await loadGame(); // ต้องพร้อมก่อนเข้าห้อง เพราะรอบอาจเริ่มทันที
    if (mine !== attempt) return;
    const joined = await connect(join, savedName());
    if (mine !== attempt) return void joined.leave();
    forgetInvite();
    enter(joined, join);
  } catch (e) {
    if (mine !== attempt) return;
    const key = reason(e, join);
    forgetInvite();
    if (key === 'error.invalid_name') return showEntry({ back: main, done: proceed });
    if (join.kind === 'code') return showJoin(rooms, join.code, key);
    if (join.kind === 'create') return showCreate(rooms, key);
    modes();
    toast(t(key), 'error');
  } finally {
    clearTimeout(waking);
  }
}

function enter(joined: Room, join: Join) {
  // เล่นอีกครั้งจากห้องบอท ต้องกลับไปห้องบอท ไม่ใช่จับคู่
  const again = () => void play(join.kind === 'bots' ? join : { kind: 'quick' });
  room = joined;
  const names = new Map<number, string>();
  let lobby: LobbyMessage | undefined;
  let finished = false;
  let dropped = false; // กำลังลองกลับเข้าห้อง
  let ticker: ReturnType<typeof setInterval> | undefined;
  // เปิดปิดไมค์กลางเกม: เซิร์ฟเวอร์สลับกติกาเสียงให้ทันที
  const reportMic = () => joined.connection.isOpen && joined.send(ClientMessage.micStatus, micOn());
  micEvents.status = reportMic;
  reportMic();

  const lobbyView = createLobby({
    start: () => joined.send(ClientMessage.startMatch),
    ready: (on) => joined.send(ClientMessage.setReady, on),
    leave: modes,
  });

  function begun(myId: number) {
    const others = () => [...names].filter(([id]) => id !== myId).map(([id, name]) => ({ id, name }));
    const pause = (volumes: Map<number, number>, alive: boolean) => {
      const back = () => pause(volumes, alive);
      const open = (tab: SettingsTab) => showSettings({ close: back, tab, game: { volumes, players: others() } });
      showPause({
        alive,
        ping: (report) => (joined.connection.isOpen ? (joined.ping(report), true) : false),
        resume: () => (hideScreen(), game?.resume()),
        settings: () => open('general'),
        audio: () => open('audio'),
        quit: main,
      });
    };
    hideScreen();
    clearToasts();
    toast(t('matchStart'));
    matchStarted(join.kind === 'bots' && join.survival ? 'survival' : join.kind);
    game = startGame(joined, myId, names, {
      pause,
      toRooms: modes,
      died: (death) => {
        if (finished) return; // ตายพร้อมจบรอบ: หน้าสรุปผลขึ้นแล้ว
        matchEnded('lose');
        closeModals();
        showDeath(death, death?.killer ? names.get(death.killer) : undefined, {
          spectate: () => (hideScreen(), game?.spectate()),
          findRoom: again,
          leave: main,
        });
      },
    });
  }

  on(joined, 'lobby', (message) => {
    if (room !== joined) return;
    lobby = message;
    for (const p of message.players) names.set(p.id, p.name);
    clearInterval(ticker);
    if (message.phase === 'WAITING' || message.phase === 'COUNTDOWN') {
      if (join.kind === 'bots') return; // เริ่มทันที ไม่มีช่วงรอ
      lobbyView.update(message);
      if (message.phase === 'COUNTDOWN') {
        ticker = setInterval(() => {
          if (room !== joined || !lobby || lobby.countdownSec <= 0) return clearInterval(ticker);
          lobby.countdownSec--;
          lobbyView.tick(lobby);
        }, 1000);
      }
    } else if (!finished && !game) begun(message.yourId);
  });
  on(joined, 'result', (result) => {
    if (room !== joined) return;
    finished = true;
    clearInterval(ticker);
    closeModals();
    const myId = lobby?.yourId ?? -1;
    matchEnded(result.winner === null && result.nights === undefined ? 'draw' : result.winner === myId ? 'win' : 'lose');
    game?.dispose();
    game = undefined;
    showResult(result, myId, { again, leave: main });
  });
  joined.onDrop(() => {
    if (room !== joined || finished || dropped) return; // SDK เรียกซ้ำทุกครั้งที่ลองใหม่ไม่สำเร็จ
    toast(t('error.dropped'), 'error');
    dropped = true;
    showReconnecting(cfg.reconnectSec, main, lost);
  });
  joined.onReconnect(() => {
    if (room !== joined || finished) return;
    dropped = false;
    hideReconnecting();
    toast(t('reconnected'), 'ok');
    reportMic();
  });
  const lost = () => {
    clearInterval(ticker);
    if (room !== joined || finished) return;
    modes();
    toast(t('error.disconnected'), 'error');
  };
  joined.onLeave(lost);
  joined.send(ClientMessage.ready);
}

main();
addEventListener('pointerdown', unlockAudio); // เบราว์เซอร์ให้เริ่มเสียงได้หลังกดครั้งแรก
// เตรียมเสียงและภาพไว้ก่อน ไม่ให้สะดุดตอนใช้ครั้งแรก
setTimeout(() => {
  prepareSounds();
  prepareScares();
  loadGame().catch(() => {}); // พลาดได้ จะลองใหม่ตอนกดเล่น
}, 300);
