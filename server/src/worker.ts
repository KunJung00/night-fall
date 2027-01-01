// Worker ตัวเดียวบน Cloudflare: เสิร์ฟหน้าเว็บ (static assets) และรับ WebSocket ที่ /ws (ห้อง) กับ /online (ตัวเลขคนออนไลน์)
import { DurableObject, exports } from 'cloudflare:workers';
import { net, room as cfg, type Difficulty } from '@game/shared/config.ts';
import { frame, link, unframe } from '@game/shared/wire.ts';
import { GameRoom, type Conn } from './rooms/GameRoom.ts';
import { loadRecast } from './systems/navmesh.ts';
// แพ็กเกจไม่ได้ export ไฟล์ .wasm จึงต้องอ้างด้วยพาธตรง
import recastWasm from '../../node_modules/@recast-navigation/wasm/dist/recast-navigation.wasm.wasm';

// โหลดตอนเปิด Worker: ห้องอัตโนมัติก็อาจต้องใช้บอท และทุกห้องใช้ก้อนเดียวกัน
await loadRecast(recastWasm);

interface Env {
  JOIN_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

const presence = () => exports.Presence.getByName('main');
const directory = () => exports.Directory.getByName('main');
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(cfg.codeLength)), (n) => cfg.codeAlphabet[n % cfg.codeAlphabet.length]).join('');
const SWEEP = 60_000;
const STALE = 150_000; // แท็บที่ซ่อนอยู่ ping ได้ราวนาทีละครั้ง จึงเผื่อไว้
const codePattern = new RegExp(`^[${cfg.codeAlphabet}]{${cfg.codeLength}}$`);

/** จับคู่อัตโนมัติ: จำรหัสห้องที่ยังรับคน */
export class Directory extends DurableObject {
  async quick(): Promise<string> {
    const [code] = await this.openCodes();
    if (code) return code;
    const fresh = newCode();
    await this.set(fresh, true);
    return fresh;
  }

  async set(code: string, open: boolean): Promise<void> {
    const codes = new Set(await this.openCodes());
    if (open === codes.has(code)) return;
    if (open) codes.add(code);
    else codes.delete(code);
    await this.ctx.storage.put('open', [...codes]);
  }

  private async openCodes(): Promise<string[]> {
    return (await this.ctx.storage.get<string[]>('open')) ?? [];
  }
}

/** นับคนที่เปิดเกมอยู่: หนึ่งหน้าเว็บหนึ่งสาย tag คือรหัสของเบราว์เซอร์ เปิดหลายแท็บจึงนับคนเดียว */
export class Presence extends DurableObject {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  override async fetch(request: Request): Promise<Response> {
    const { 0: client, 1: socket } = new WebSocketPair();
    this.ctx.acceptWebSocket(socket, [new URL(request.url).searchParams.get('id')!]);
    socket.serializeAttachment(Date.now());
    this.broadcast();
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + SWEEP);
    return new Response(null, { status: 101, webSocket: client });
  }

  override webSocketMessage() {}
  override webSocketClose(socket: WebSocket) {
    this.broadcast(socket);
  }
  override webSocketError(socket: WebSocket) {
    this.broadcast(socket);
  }

  /** เน็ตหลุดเงียบ ๆ ไม่มี close: ตัดสายที่ไม่ ping นานเกินไป */
  override async alarm() {
    for (const socket of this.ctx.getWebSockets()) {
      const at = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? (socket.deserializeAttachment() as number);
      if (Date.now() - at > STALE) socket.close(1001, 'silent');
    }
    this.broadcast();
    if (this.ctx.getWebSockets().length) await this.ctx.storage.setAlarm(Date.now() + SWEEP);
  }

  private broadcast(leaving?: WebSocket) {
    const open = this.ctx.getWebSockets().filter((s) => s !== leaving && s.readyState === WebSocket.OPEN);
    const count = String(new Set(open.map((s) => this.ctx.getTags(s)[0])).size);
    for (const socket of open) socket.send(count);
  }
}

/** ห้องหนึ่งห้องต่อหนึ่ง object สถานะอยู่ในหน่วยความจำ ระหว่างมีคนต่ออยู่ object ไม่ถูกปิด */
export class RoomObject extends DurableObject {
  private room?: GameRoom;
  private timer?: ReturnType<typeof setInterval>;
  private listed = false;
  private readonly seen = new Map<WebSocket, { conn: Conn; at: number }>();

  override async fetch(request: Request): Promise<Response> {
    const query = new URL(request.url).searchParams;
    const code = query.get('code')!;
    const join = query.get('join');
    const { 0: client, 1: socket } = new WebSocketPair();
    socket.binaryType = 'arraybuffer'; // ค่าเริ่มต้นของ Workers รุ่นใหม่คือ Blob เฟรมเสียงจะหายเงียบ ๆ
    socket.accept();
    const conn: Conn = {
      send: (type, payload) => this.write(socket, JSON.stringify([type, payload])),
      sendBytes: (type, bytes) => this.write(socket, frame(type, bytes)),
      close: () => socket.close(link.endedCode, 'closed'),
    };
    const reject = (reason: string) => {
      conn.send('error', reason);
      socket.close(link.endedCode, reason);
      this.settle();
      return new Response(null, { status: 101, webSocket: client });
    };

    const token = query.get('token');
    if (token) {
      if (!this.room?.reconnect(conn, token)) return reject('not found');
    } else {
      if (!this.room) {
        if (join === 'code') return reject('not found');
        this.room = new GameRoom(code, {
          private: join === 'create',
          bots: join === 'bots',
          difficulty: (query.get('difficulty') ?? undefined) as Difficulty | undefined, // GameRoom ตรวจค่าเอง
          survival: query.get('survival') === 'true',
          roomName: query.get('roomName') ?? undefined,
          maxPlayers: Number(query.get('maxPlayers')) || undefined,
        });
      } else if (join === 'create' || join === 'bots') return reject('is locked'); // รหัสซ้ำ
      const error = this.room.join(conn, query.get('name'), crypto.randomUUID());
      if (error) return reject(error);
    }
    this.listen(socket, conn);
    this.start();
    this.settle();
    return new Response(null, { status: 101, webSocket: client });
  }

  private write(socket: WebSocket, data: string | Uint8Array) {
    if (socket.readyState === WebSocket.OPEN) socket.send(data);
  }

  private listen(socket: WebSocket, conn: Conn) {
    const state = { conn, at: Date.now() };
    this.seen.set(socket, state);
    let count = 0;
    let windowStart = state.at;
    const gone = () => {
      if (!this.seen.delete(socket)) return;
      this.room?.drop(conn);
      this.settle();
    };
    socket.addEventListener('close', gone);
    socket.addEventListener('error', gone);
    socket.addEventListener('message', ({ data }) => {
      state.at = Date.now();
      if (state.at - windowStart >= 1000) [windowStart, count] = [state.at, 0];
      const size = typeof data === 'string' ? data.length : (data as ArrayBuffer).byteLength;
      if (++count > link.maxPerSec || size > link.maxBytes) {
        socket.close(1008, 'too much');
        return gone();
      }
      if (typeof data !== 'string') {
        const message = unframe(data as ArrayBuffer);
        if (message?.type === 'voice') this.room?.voice(conn, message.bytes);
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(data);
      } catch {
        return;
      }
      if (!Array.isArray(parsed)) return;
      const [type, payload] = parsed;
      if (typeof type !== 'string') return;
      if (type === 'ping') return conn.send('pong');
      if (type === 'leave') {
        this.seen.delete(socket);
        this.room?.leave(conn);
        socket.close(1000, 'left');
      } else this.room?.message(conn, type, payload);
      this.settle();
    });
  }

  private start() {
    let last = Date.now();
    let checked = last;
    this.timer ??= setInterval(() => {
      const now = Date.now();
      if (now - checked >= 1000) {
        checked = now;
        for (const [socket, { conn, at }] of this.seen) {
          if (now - at < link.silentSec * 1000) continue;
          this.seen.delete(socket);
          socket.close(1001, 'silent');
          this.room?.drop(conn);
        }
      }
      this.room?.tick(now - last);
      last = now;
      this.settle();
    }, 1000 / net.tickRate);
  }

  /** บอกสารบบเมื่อสถานะรับคนเปลี่ยน และทิ้งห้องที่ว่าง */
  private settle() {
    const open = !!this.room?.open && !this.room.empty;
    const code = this.ctx.id.name!;
    if (open !== this.listed) {
      this.listed = open;
      this.ctx.waitUntil(directory().set(code, open));
    }
    if (!this.room?.empty) return;
    // รหัสที่สารบบแจกแล้วแต่ไม่มีใครเข้าสำเร็จ ต้องถอนด้วย
    this.ctx.waitUntil(directory().set(code, false));
    clearInterval(this.timer);
    this.timer = undefined;
    this.room = undefined;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/ws' && url.pathname !== '/online') return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
    const origin = request.headers.get('Origin');
    if (origin && URL.parse(origin)?.host !== url.host) return new Response('Forbidden', { status: 403 });

    const address = request.headers.get('CF-Connecting-IP');
    if (address && env.JOIN_LIMIT && !(await env.JOIN_LIMIT.limit({ key: address })).success) return new Response('Too many requests', { status: 429 });

    if (url.pathname === '/online') {
      const id = url.searchParams.get('id') ?? '';
      if (!/^[\w-]{8,64}$/.test(id)) return new Response('Bad request', { status: 400 });
      return presence().fetch(request);
    }

    const join = url.searchParams.get('join');
    let code = url.searchParams.get('code')?.toUpperCase() ?? '';
    if (!url.searchParams.has('token')) {
      if (join === 'quick') code = await directory().quick();
      else if (join === 'create' || join === 'bots') code = newCode();
    }
    if (!codePattern.test(code)) code = 'INVALID'; // ให้ object ตอบ not found ทางเดียวกับห้องที่ไม่มี
    url.searchParams.set('code', code);
    // ผู้เล่นอยู่ไทย: ขอให้สร้างห้องใกล้เอเชียตะวันออกเฉียงใต้
    return exports.RoomObject.getByName(code, { locationHint: 'apac-se' }).fetch(new Request(url, request));
  },
} satisfies ExportedHandler<Env>;
