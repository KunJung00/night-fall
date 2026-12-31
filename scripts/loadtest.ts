// จำลองผู้เล่น 10 คนต่อห้องจับคู่จริง: เดิน เล็ง ยิง แล้ววัดความสม่ำเสมอของ snapshot
// ใช้: npm run loadtest -- [url] [วินาที]   เช่น npm run loadtest -- https://เว็บเกม 60
// ระวัง: ยิงใส่เว็บจริงกินโควตา requests ของวันนั้นด้วย
import { net, room } from '../shared/config.ts';
import { ClientMessage } from '../shared/messages.ts';
import { Button } from '../shared/movement.ts';
import { decodeSnapshot } from '../shared/snapshot.ts';
import { unframe } from '../shared/wire.ts';

const base = new URL(process.argv[2] ?? 'http://localhost:5173');
const seconds = Number(process.argv[3] ?? 25);
base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';

const gaps: number[] = [];
const lags: number[] = [];
let received = 0;
let sent = 0;
let closed = 0;
let playing = 0;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function join(index: number): Promise<{ stop(): void }> {
  return new Promise((resolve, reject) => {
    const url = new URL('/ws', base);
    url.search = new URLSearchParams({ join: 'quick', name: `Load${index}` }).toString();
    const socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    let seq = 0;
    let last = 0;
    let tick = 0;
    let yaw = Math.random() * 7;
    let buttons: number = Button.forward;
    let started = false;
    let timers: ReturnType<typeof setInterval>[] = [];
    const sentAt = new Map<number, number>();
    const send = (type: string, payload?: unknown) => {
      sent++;
      socket.send(JSON.stringify([type, payload]));
    };
    const begin = () => {
      started = true;
      playing++;
      timers.push(
        setInterval(() => {
          if (Math.random() < 0.1) {
            yaw += Math.random() * 2 - 1;
            buttons = Button.forward | (Math.random() < 0.3 ? Button.sprint : 0) | (Math.random() < 0.2 ? Button.jump : 0) | (Math.random() < 0.2 ? Button.aim : 0);
          }
          const batch = Array.from({ length: net.inputBatch }, () => ({ seq: ++seq, buttons, yaw, pitch: 0 }));
          sentAt.set(seq, performance.now());
          send(ClientMessage.input, batch);
        }, (1000 / net.inputRate) * net.inputBatch),
        // ยิงขึ้นฟ้า: กินแรงเซิร์ฟเวอร์เท่ากัน แต่ไม่มีใครตายจนรอบจบก่อนวัดเสร็จ
        setInterval(() => send(ClientMessage.fire, { seq, renderTick: tick, yaw, pitch: -0.6 }), 250),
        setInterval(() => send(ClientMessage.reload), 3000),
      );
    };
    socket.onmessage = ({ data }) => {
      if (typeof data === 'string') {
        const [type, payload] = JSON.parse(data);
        if (type === 'joined') {
          timers.push(setInterval(() => send('ping'), 3000));
          send(ClientMessage.ready);
          resolve({
            stop() {
              timers.forEach(clearInterval);
              timers = [];
              socket.onclose = null;
              socket.close();
            },
          });
        } else if (type === 'error') reject(new Error(payload));
        return;
      }
      const message = unframe(data);
      received += data.byteLength;
      if (message?.type !== 'snapshot') return;
      const now = performance.now();
      const s = decodeSnapshot(message.bytes);
      tick = s.tick;
      if (!started) begin();
      if (last) gaps.push(now - last);
      last = now;
      const at = sentAt.get(s.ack);
      if (at) lags.push(now - at);
      for (const k of sentAt.keys()) if (k <= s.ack) sentAt.delete(k);
    };
    socket.onclose = () => closed++;
    socket.onerror = () => reject(new Error('เชื่อมต่อไม่ได้'));
  });
}

const at = (list: number[], q: number) => list.sort((a, b) => a - b)[Math.floor(list.length * q)]?.toFixed(1) ?? '-';
const clients = [];
for (let i = 0; i < room.maxPlayers; i++) clients.push(await join(i));
await wait((room.countdownFullSec + 1) * 1000);
gaps.length = lags.length = received = sent = 0;
await wait(seconds * 1000);
console.log(`ผู้เล่นในรอบ ${playing}/${room.maxPlayers}  หลุด ${closed}`);
console.log(`ช่วงห่าง snapshot (เป้า ${1000 / net.snapshotRate} ms)  p50 ${at(gaps, 0.5)}  p95 ${at(gaps, 0.95)}  p99 ${at(gaps, 0.99)}  มากสุด ${at(gaps, 0.9999)}`);
console.log(`ส่ง input ถึงเห็นผล  p50 ${at(lags, 0.5)}  p95 ${at(lags, 0.95)} ms`);
console.log(`ต่อคน: รับ ${(received / seconds / room.maxPlayers / 1024).toFixed(1)} KB/วินาที  ส่ง ${(sent / seconds / room.maxPlayers).toFixed(1)} ข้อความ/วินาที`);
clients.forEach((c) => c.stop());
process.exit(playing === room.maxPlayers && closed === 0 ? 0 : 1);
