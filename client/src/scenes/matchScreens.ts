// หน้าจอระหว่างและหลังรอบ: พัก ตาย สรุปผล
import type { DeathMessage, ResultMessage } from '@game/shared/messages.ts';
import { play } from '../audio/engine.ts';
import { t } from '../i18n/index.ts';
import { button } from '../ui/components.ts';
import { h } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { clearToasts, confirm } from '../ui/overlay.ts';
import { showScreen } from './shell.ts';

export const clock = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

export function showPause(a: { alive: boolean; ping(report: (ms: number) => void): boolean; resume(): void; settings(): void; audio(): void; quit(): void }) {
  const status = h('span', { textContent: t('net.checking') });
  const row = h('p', { className: 'net' }, icon('signal'), status);
  const check = () => {
    const open = a.ping((ms) => {
      status.textContent = t('net.ok', { ms });
      row.dataset.state = ms > 200 ? 'warn' : 'ok';
    });
    if (open) return;
    status.textContent = t('net.lost');
    row.dataset.state = 'error';
  };
  showScreen({
    name: 'pause',
    bg: 'game',
    title: t('paused'),
    body: [
      h('nav', { className: 'menu' },
        button({ label: t('resume'), icon: 'play', variant: 'primary', esc: true, onClick: a.resume }),
        button({ label: t('settings'), icon: 'gear', onClick: a.settings }),
        button({ label: t('set.audioFull'), icon: 'speaker', onClick: a.audio }),
        button({
          label: t('toMain'), icon: 'exit',
          onClick: () => confirm(t('toMain'), t(a.alive ? 'quitMatchAsk' : 'quitWatchAsk'), t('leaveMatch'), a.quit),
        }),
      ),
      a.alive && h('p', { className: 'note', textContent: t('pausedNote') }),
      row,
    ],
  });
  check();
  const timer = setInterval(() => (row.isConnected ? check() : clearInterval(timer)), 2000);
}

export function showDeath(death: DeathMessage | undefined, killer: string | undefined, a: { spectate(): void; findRoom(): void; leave(): void }) {
  clearToasts();
  showScreen({
    name: 'death',
    bg: 'death',
    body: [
      h('h1', { className: 'brush', textContent: t('dead') }),
      h('p', { className: 'cause', textContent: killer ? t('deadBy', { name: killer }) : t(death?.cause === 'listener' ? 'deadByListener' : 'deadPlain') }),
      h('nav', { className: 'menu' },
        button({ label: t('spectate'), icon: 'eye', variant: 'primary', onClick: a.spectate }),
        button({ label: t('findRoom'), icon: 'users', onClick: a.findRoom }),
        button({ label: t('leaveMatch'), icon: 'exit', onClick: a.leave }),
      ),
    ],
  });
  play('uiDeath', 0.9);
}

export function showResult(result: ResultMessage, myId: number, a: { again(): void; leave(): void }) {
  const winner = result.stats.find((s) => s.id === result.winner);
  const won = result.winner === myId;
  const nights = result.nights; // มีค่า = โหมดเอาชีวิตรอด
  const stats = [...result.stats].sort((x, y) => Number(y.id === result.winner) - Number(x.id === result.winner) || y.survivedSec - x.survivedSec || y.kills - x.kills);
  const facts: [string, string][] = [
    ...(nights === undefined ? [] : [[t('res.nights'), String(nights)] as [string, string]]),
    [t('res.duration'), clock(Math.max(0, ...result.stats.map((s) => s.survivedSec)))],
    ...(nights === undefined ? [[t('res.eliminated'), t('people', { count: result.stats.length - (winner ? 1 : 0) })] as [string, string]] : []),
    [t('res.total'), t('people', { count: result.stats.length })],
  ];
  clearToasts();
  showScreen({
    name: 'result',
    bg: 'gate',
    title: t('results'),
    body: [
      h('div', { className: `verdict ${winner ? '' : 'draw'}` },
        h('p', { textContent: nights !== undefined ? t(won ? 'night.won' : 'night.lost') : t(winner ? 'lastSurvivor' : 'drawText') }),
        winner && icon('crown'),
        h('h2', { textContent: won ? t('victory') : nights !== undefined ? t('night.count', { night: nights }) : t(winner ? 'winnerWord' : 'draw') }),
        winner && h('strong', { textContent: winner.name }),
      ),
      h('div', { className: 'summary' },
        h('dl', { className: 'facts' }, ...facts.map(([k, v]) => h('div', {}, h('dt', { textContent: k }), h('dd', { textContent: v })))),
        h('table', {},
          h('thead', {}, h('tr', {}, ...(['rank', 'player', 'kills', 'survived'] as const).map((k) => h('th', { textContent: t(k) })))),
          h('tbody', {}, ...stats.map((s, i) => h('tr', { className: s.id === myId ? 'you' : '' }, ...[String(i + 1), s.name, String(s.kills), clock(s.survivedSec)].map((v) => h('td', { textContent: v }))))),
        ),
      ),
    ],
    footer: [button({ label: t('toMain'), icon: 'exit', onClick: a.leave }), button({ label: t('playAgain'), icon: 'retry', variant: 'primary', onClick: a.again })],
  });
  play(won ? 'uiWin' : 'uiFound', 0.9);
}
