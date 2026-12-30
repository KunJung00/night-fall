import type { Room } from '@colyseus/sdk';
import { net } from '@game/shared/config.ts';
import { ClientMessage, type LobbyMessage } from '@game/shared/messages.ts';
import { connect, on, type Join } from './net/connection.ts';
import { getLang, setLang, type Key } from './i18n/index.ts';
import { startGame } from './scenes/game.ts';
import { prepareSounds } from './audio/engine.ts';
import { micEvents, micOn } from './audio/mic.ts';
import { prepareScares } from './horror/jumpscare.ts';
import { hideScreen, showLobby, showMenu, showNotice, showResult, showSettings } from './scenes/screens.ts';

setLang(getLang());

let room: Room | undefined;
let stopGame: (() => void) | undefined;

function reset() {
  stopGame?.();
  stopGame = undefined;
  const old = room;
  room = undefined;
  void old?.leave();
}

function menu(error?: Key) {
  reset();
  showMenu(play, error);
}

async function play(join: Join, name: string) {
  reset();
  showNotice('connecting');
  const waking = setTimeout(() => showNotice('waking'), net.wakingNoticeSec * 1000);
  try {
    enter(await connect(join, name), name, join);
  } catch (e) {
    const message = e instanceof Error ? e.message : '';
    menu(
      message.includes('invalid_name') ? 'error.invalid_name'
      : message.includes('already_started') ? 'error.already_started'
      : join.kind === 'code' ? 'error.room'
      : 'error.network',
    );
  } finally {
    clearTimeout(waking);
  }
}

function enter(joined: Room, name: string, join: Join) {
  // เล่นอีกครั้งจากห้องบอท ต้องกลับไปห้องบอท ไม่ใช่จับคู่
  const again: Join = join.kind === 'bots' ? join : { kind: 'quick' };
  room = joined;
  const names = new Map<number, string>();
  let lobby: LobbyMessage | undefined;
  let finished = false;
  let ticker: ReturnType<typeof setInterval> | undefined;
  // เปิดปิดไมค์กลางเกม: เซิร์ฟเวอร์สลับกติกาเสียงให้ทันที
  const reportMic = () => joined.connection.isOpen && joined.send(ClientMessage.micStatus, micOn());
  micEvents.status = reportMic;
  reportMic();

  const drawLobby = () => lobby && showLobby(lobby, { start: () => joined.send(ClientMessage.startMatch), leave: () => menu() });

  on(joined, 'lobby', (message) => {
    lobby = message;
    for (const p of message.players) names.set(p.id, p.name);
    clearInterval(ticker);
    if (message.phase === 'WAITING' || message.phase === 'COUNTDOWN') {
      drawLobby();
      if (message.phase === 'COUNTDOWN') {
        ticker = setInterval(() => {
          if (room !== joined || !lobby || lobby.countdownSec <= 0) return clearInterval(ticker);
          lobby.countdownSec--;
          drawLobby();
        }, 1000);
      }
    } else if (!finished) {
      hideScreen();
      stopGame ??= startGame(joined, message.yourId, names, {
        findRoom: () => play(again, name),
        menu: (volumes) =>
          showSettings({
            close: hideScreen,
            game: { volumes, players: [...names].filter(([id]) => id !== message.yourId).map(([id, n]) => ({ id, name: n })), leave: () => menu() },
          }),
      });
    }
  });
  on(joined, 'death', () => {});
  on(joined, 'phase', () => {});
  on(joined, 'result', (result) => {
    finished = true;
    clearInterval(ticker);
    stopGame?.();
    stopGame = undefined;
    showResult(result, { again: () => play(again, name), leave: () => menu() });
  });
  joined.onDrop(() => room === joined && !finished && showNotice('reconnecting'));
  joined.onReconnect(() => {
    if (room !== joined || finished) return;
    hideScreen();
    reportMic();
  });
  joined.onLeave(() => {
    clearInterval(ticker);
    if (room === joined && !finished) menu('error.disconnected');
  });
  joined.send(ClientMessage.ready);
}

showMenu(play);
// เตรียมเสียงและภาพไว้ก่อน ไม่ให้สะดุดตอนใช้ครั้งแรก
setTimeout(() => {
  prepareSounds();
  prepareScares();
}, 300);
