import { room as cfg } from '@game/shared/config.ts';
import type { Difficulty } from '@game/shared/config.ts';
import type { JoinOptions, ServerMessages } from '@game/shared/messages.ts';
import { frame, link, unframe, type BinaryType } from '@game/shared/wire.ts';

export type Join = { kind: 'quick' } | { kind: 'create'; roomName?: string; maxPlayers?: number } | { kind: 'bots'; difficulty: Difficulty; survival: boolean } | { kind: 'code'; code: string };

/** สายถึงห้องหนึ่งห้อง หลุดแล้วลองกลับเข้าเองภายในเวลาที่เซิร์ฟเวอร์เก็บที่นั่งไว้ */
export class Room {
  private socket?: WebSocket;
  private code = '';
  private token = '';
  private done = false;
  private heard = 0;
  private heartbeat?: ReturnType<typeof setInterval>;
  private retry?: ReturnType<typeof setTimeout>;
  private readonly handlers = new Map<string, (payload: any) => void>();
  private pong?: (ms: number) => void;
  private pingAt = 0;
  private events: { drop?: () => void; reconnect?: () => void; leave?: () => void } = {};

  get connection() {
    return { isOpen: this.socket?.readyState === WebSocket.OPEN };
  }

  open(query: Record<string, string>): Promise<this> {
    return new Promise((resolve, reject) => {
      const url = new URL('/ws', location.href);
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      url.search = new URLSearchParams(query).toString();
      const socket = new WebSocket(url);
      socket.binaryType = 'arraybuffer';
      let joined = false;
      const timeout = setTimeout(() => socket.close(), link.silentSec * 1000);
      socket.onmessage = ({ data }) => {
        this.heard = Date.now();
        if (typeof data !== 'string') {
          const message = unframe(data);
          if (message) this.handlers.get(message.type)?.(message.bytes);
          return;
        }
        const [type, payload] = JSON.parse(data);
        if (type === 'joined') {
          joined = true;
          clearTimeout(timeout);
          [this.code, this.token] = [payload.code, payload.token];
          this.socket = socket;
          this.beat();
          resolve(this);
        } else if (type === 'error') reject(new Error(payload));
        else if (type === 'pong') this.pong?.(Math.round(performance.now() - this.pingAt));
        else this.handlers.get(type)?.(payload);
      };
      socket.onclose = ({ code }) => {
        clearTimeout(timeout);
        if (!joined) return reject(new Error('network'));
        if (this.socket === socket) this.lost(code === link.endedCode);
      };
    });
  }

  private beat() {
    clearInterval(this.heartbeat);
    this.heartbeat = setInterval(() => {
      if (Date.now() - this.heard < link.silentSec * 1000) return this.write(JSON.stringify(['ping']));
      // สายเงียบแต่ยังไม่ปิด: ปิดเองไม่ต้องรอเบราว์เซอร์
      this.socket?.close();
      this.lost(false);
    }, link.pingSec * 1000);
  }

  private lost(ended: boolean) {
    clearInterval(this.heartbeat);
    this.socket = undefined;
    if (this.done) return;
    if (ended) return this.finish();
    this.events.drop?.();
    const until = Date.now() + cfg.reconnectSec * 1000;
    const again = () => {
      if (this.done) return;
      this.open({ code: this.code, token: this.token }).then(
        () => (this.done ? this.close() : this.events.reconnect?.()),
        (e: Error) => {
          if (e.message !== 'not found' && Date.now() < until) this.retry = setTimeout(again, 1000);
          else this.finish();
        },
      );
    };
    this.retry = setTimeout(again, 1000);
  }

  private finish() {
    this.done = true;
    this.events.leave?.();
  }

  private write(data: string | Uint8Array<ArrayBuffer>) {
    if (this.connection.isOpen) this.socket!.send(data);
  }

  private close() {
    this.done = true;
    clearInterval(this.heartbeat);
    clearTimeout(this.retry);
    this.socket?.close(1000);
  }

  send(type: string, payload?: unknown) {
    this.write(JSON.stringify([type, payload]));
  }

  sendBytes(type: BinaryType, bytes: Uint8Array) {
    this.write(frame(type, bytes));
  }

  ping(report: (ms: number) => void) {
    this.pong = report;
    this.pingAt = performance.now();
    this.send('ping');
  }

  async leave() {
    if (this.done) return;
    this.send('leave');
    this.close();
  }

  onMessage<T>(type: string, handler: (payload: T) => void) {
    this.handlers.set(type, handler);
  }

  onDrop(handler: () => void) {
    this.events.drop = handler;
  }
  onReconnect(handler: () => void) {
    this.events.reconnect = handler;
  }
  onLeave(handler: () => void) {
    this.events.leave = handler;
  }
}

export async function connect(join: Join, name: string): Promise<Room> {
  const options: JoinOptions = { name };
  if (join.kind === 'create') Object.assign(options, { roomName: join.roomName, maxPlayers: join.maxPlayers });
  if (join.kind === 'bots') Object.assign(options, { difficulty: join.difficulty, survival: join.survival });
  const query: Record<string, string> = { join: join.kind };
  for (const [key, value] of Object.entries(options)) if (value !== undefined) query[key] = String(value);
  if (join.kind === 'code') query.code = join.code;
  // ห้องที่จับคู่ให้อาจเต็มหรือเริ่มไปพอดี: ขอใหม่
  for (let tries = 1; ; tries++) {
    try {
      return await new Room().open(query);
    } catch (e) {
      if (join.kind !== 'quick' || tries >= 3 || (e as Error).message !== 'is locked') throw e;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

export function on<K extends keyof ServerMessages>(room: Room, type: K, handler: (payload: ServerMessages[K]) => void) {
  room.onMessage<ServerMessages[K]>(type, handler);
}
