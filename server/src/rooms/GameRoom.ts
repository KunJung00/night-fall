// กติกาของห้องหนึ่งห้อง ไม่รู้จัก Cloudflare: RoomObject เป็นคนต่อสายและเดินเวลาให้ จึงเทสต์ได้ตรง ๆ
import { difficulty, net, room as cfg, voice, type Difficulty } from '@game/shared/config.ts';
import { ClientMessage, type JoinOptions, type LobbyMessage, type Phase } from '@game/shared/messages.ts';
import { map } from '@game/shared/map.ts';
import { encodeSnapshot } from '@game/shared/snapshot.ts';
import type { BinaryType } from '@game/shared/wire.ts';
import { Bots, withAllies, withBots } from '../systems/bots.ts';
import { Match, type Emit } from '../systems/match.ts';
import { Nights } from '../systems/nights.ts';

export interface Conn {
  send(type: string, payload?: unknown): void;
  sendBytes(type: BinaryType, bytes: Uint8Array): void;
  close(): void;
}

export type JoinError = 'invalid_name' | 'already_started' | 'is locked';

interface Seat {
  id: number;
  name: string;
  token: string;
  conn?: Conn; // ไม่มี = หลุดอยู่ รอกลับเข้ามา
  dropAt: number;
  ready: boolean;
}

export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(/\p{C}/gu, '').trim();
  const length = [...name].length;
  return length >= cfg.nameMin && length <= cfg.nameMax ? name : null;
}

export function cleanRoomName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return [...raw.replace(/\p{C}/gu, '').trim()].slice(0, cfg.roomNameMax).join('');
}

/** จำนวนคนสูงสุดที่หัวหน้าห้องเลือก ค่าแปลกปลอมใช้ค่าเต็ม */
export function cleanLimit(raw: unknown): number {
  return Number.isInteger(raw) ? Math.max(cfg.minPrivate, Math.min(cfg.maxPlayers, raw as number)) : cfg.maxPlayers;
}

export class GameRoom {
  private maxClients = cfg.maxPlayers;
  private readonly isPrivate: boolean;
  private readonly withBots: boolean;
  private readonly displayName: string;
  private readonly mics = new Map<number, boolean>();
  private roster: { id: number; name: string }[] = [];
  private readonly seats = new Map<string, Seat>(); // token -> ที่นั่ง
  private nextId = 1;
  private phase: Phase = 'WAITING';
  private countdownEndsAt = 0;
  private closeAt = 0;
  private match?: Match;
  private bots?: Bots;
  private nights?: Nights;
  private readonly level: Difficulty;
  private readonly survival: boolean;
  private fillAt = 0; // เมื่อไรให้บอทเติมห้องอัตโนมัติ 0 = ยังไม่มีคน
  private filling = false;
  private tickDebt = 0;
  private snapshotDebt = 0;

  constructor(
    private readonly code: string,
    options: Omit<JoinOptions, 'name'>,
  ) {
    this.withBots = options.bots === true;
    this.level = options.difficulty && Object.hasOwn(difficulty, options.difficulty) ? options.difficulty : 'normal';
    this.survival = this.withBots && options.survival === true;
    this.isPrivate = this.withBots || options.private === true;
    this.displayName = this.isPrivate ? cleanRoomName(options.roomName) : '';
    if (this.isPrivate) this.maxClients = cleanLimit(options.maxPlayers);
    if (this.withBots) this.maxClients = 1;
  }

  get empty(): boolean {
    return this.seats.size === 0;
  }

  /** ห้องอัตโนมัติที่ยังรับคนได้ */
  get open(): boolean {
    return !this.isPrivate && (this.phase === 'WAITING' || this.phase === 'COUNTDOWN') && this.seats.size < this.maxClients;
  }

  join(conn: Conn, rawName: unknown, token: string): JoinError | undefined {
    const name = cleanName(rawName);
    if (!name) return 'invalid_name';
    // ห้องอัตโนมัติที่เริ่มไปแล้วนับว่าเต็ม ห้องส่วนตัวบอกตรง ๆ ว่าเริ่มแล้ว
    if (this.phase !== 'WAITING' && this.phase !== 'COUNTDOWN') return this.isPrivate ? 'already_started' : 'is locked';
    if (this.seats.size >= this.maxClients) return 'is locked';
    this.seats.set(token, { id: this.nextId++, name, token, conn, dropAt: 0, ready: false });
    conn.send('joined', { code: this.code, token });
    this.updateCountdown();
    this.broadcastLobby();
  }

  reconnect(conn: Conn, token: string): boolean {
    const seat = this.seats.get(token);
    if (!seat) return false;
    seat.conn?.close();
    seat.conn = conn;
    seat.dropAt = 0;
    conn.send('joined', { code: this.code, token });
    this.sendLobby(seat);
    return true;
  }

  /** สายหลุด: เก็บที่นั่งไว้ให้กลับมา */
  drop(conn: Conn): void {
    const seat = this.seatOf(conn);
    if (!seat) return;
    seat.conn = undefined;
    seat.dropAt = Date.now() + cfg.reconnectSec * 1000;
  }

  leave(conn: Conn): void {
    const seat = this.seatOf(conn);
    if (seat) this.remove(seat);
  }

  message(conn: Conn, type: string, payload?: any): void {
    const seat = this.seatOf(conn);
    if (!seat) return;
    const id = seat.id;
    switch (type) {
      case ClientMessage.ready:
        // ห้องบอทเริ่มทันทีที่เครื่องผู้เล่นพร้อมรับข้อความ
        if (this.withBots && this.phase === 'WAITING') this.startMatch();
        else this.sendLobby(seat);
        break;
      case ClientMessage.input: this.match?.queueInput(id, payload); break;
      case ClientMessage.fire: this.match?.queueFire(id, payload); break;
      case ClientMessage.reload: this.match?.reload(id); break;
      case ClientMessage.flashlight: this.match?.toggleFlashlight(id); break;
      case ClientMessage.switchWeapon: this.match?.switchWeapon(id, payload); break;
      case ClientMessage.pickup: this.match?.pickup(id); break;
      case ClientMessage.heal: this.match?.heal(id); break;
      case ClientMessage.loud: this.match?.loud(id); break;
      case ClientMessage.micStatus:
        this.mics.set(id, payload === true);
        this.match?.setMic(id, payload);
        break;
      case ClientMessage.startMatch:
        if (this.isPrivate && this.phase === 'WAITING' && id === this.hostId() && this.seats.size >= cfg.minPrivate) this.startMatch();
        break;
      // บอกเพื่อนว่าพร้อมแล้ว ไม่บังคับการเริ่ม หัวหน้าห้องยังตัดสินใจเอง
      case ClientMessage.setReady:
        if (!this.isPrivate || this.phase !== 'WAITING' || seat.ready === (payload === true)) break;
        seat.ready = payload === true;
        this.broadcastLobby();
        break;
    }
  }

  voice(conn: Conn, bytes: Uint8Array): void {
    const seat = this.seatOf(conn);
    if (seat) this.relayVoice(seat.id, bytes);
  }

  /** เดินเวลา: เรียกราว 30 ครั้ง/วินาที คืน true เมื่อห้องหมดอายุแล้ว */
  tick(dtMs: number): boolean {
    const now = Date.now();
    for (const seat of this.seats.values()) if (!seat.conn && now >= seat.dropAt) this.remove(seat);
    if (this.closeAt && now >= this.closeAt) {
      for (const seat of this.seats.values()) seat.conn?.close();
      this.seats.clear();
    } else this.update(dtMs);
    return this.empty;
  }

  private remove(seat: Seat) {
    this.seats.delete(seat.token);
    this.match?.forfeit(seat.id);
    this.updateCountdown();
    this.broadcastLobby();
  }

  private seatOf(conn: Conn): Seat | undefined {
    for (const seat of this.seats.values()) if (seat.conn === conn) return seat;
  }

  private hostId(): number {
    return this.seats.values().next().value?.id ?? -1;
  }

  private countdownSec(): number {
    return this.phase === 'COUNTDOWN' ? Math.max(0, Math.ceil((this.countdownEndsAt - Date.now()) / 1000)) : 0;
  }

  /** เซิร์ฟเวอร์เลือกคนรับเอง: เครื่องผู้เล่นดักฟังนอกระยะหรือข้ามช่องคนตายไม่ได้ และไม่เห็น IP กัน */
  private relayVoice(id: number, bytes: Uint8Array) {
    if (!this.match || !bytes?.length || bytes.length > voice.maxFrameBytes) return;
    const { ids, dead } = this.match.voiceAudience(id);
    if (ids.length === 0) return;
    this.bots?.hearVoice(id, ids);
    const packet = new Uint8Array(bytes.length + 2);
    packet[0] = id;
    packet[1] = dead ? 1 : 0;
    packet.set(bytes, 2);
    for (const seat of this.seats.values()) if (ids.includes(seat.id)) seat.conn?.sendBytes('voice', packet);
  }

  private sendLobby(seat: Seat) {
    const message: LobbyMessage = {
      code: this.code,
      isPrivate: this.isPrivate,
      yourId: seat.id,
      hostId: this.hostId(),
      phase: this.match?.phase ?? this.phase,
      countdownSec: this.countdownSec(),
      roomName: this.displayName,
      maxPlayers: this.withBots ? cfg.maxPlayers : this.maxClients,
      players: this.match
        ? this.roster.map((p) => ({ ...p, ready: true }))
        : [...this.seats.values()].map((s) => ({ id: s.id, name: s.name, ready: s.ready || s.id === this.hostId() })),
    };
    seat.conn?.send('lobby', message);
    if (this.match) seat.conn?.send('items', this.match.itemList());
    if (this.nights) seat.conn?.send('night', this.nights.message);
  }

  private broadcastLobby() {
    // ระหว่างเล่นไม่ต้องส่งรายชื่อใหม่ (เครื่องผู้เล่นเก็บชื่อไว้แล้ว)
    if (this.phase === 'WAITING' || this.phase === 'COUNTDOWN') for (const seat of this.seats.values()) this.sendLobby(seat);
  }

  /** ห้องอัตโนมัติ: เริ่มนับเมื่อครบขั้นต่ำ ยกเลิกเมื่อคนออกจนไม่ครบ */
  private updateCountdown() {
    if (this.isPrivate || (this.phase !== 'WAITING' && this.phase !== 'COUNTDOWN')) return;
    if (this.seats.size === 0) this.fillAt = 0;
    else this.fillAt ||= Date.now() + cfg.botFillSec * 1000;
    if (this.seats.size < cfg.minPublic) {
      if (this.filling && this.seats.size > 0) return; // บอทกำลังจะมา นับต่อ
      this.filling = false;
      this.phase = 'WAITING';
      return;
    }
    const full = this.seats.size >= cfg.maxPlayers;
    const endsAt = Date.now() + (full ? cfg.countdownFullSec : cfg.countdownSec) * 1000;
    if (this.phase === 'WAITING' || (full && endsAt < this.countdownEndsAt)) this.countdownEndsAt = endsAt;
    this.phase = 'COUNTDOWN';
  }

  private readonly emit: Emit = (type, payload, toId) => {
    this.bots?.receive(type, payload, toId);
    for (const seat of this.seats.values()) if (toId === undefined || seat.id === toId) seat.conn?.send(type, payload);
    if (toId === undefined && type === 'result') {
      this.phase = 'ENDED';
      this.closeAt = Date.now() + cfg.resultSec * 1000;
    }
  };

  private startMatch() {
    this.phase = 'PLAYING';
    const seats = [...this.seats.values()];
    const total = this.withBots ? cfg.maxPlayers : !this.isPrivate && seats.length < cfg.minPublic ? cfg.botFillTo : 0;
    const entries = this.survival ? withAllies(seats[0], map) : withBots(seats, total);
    const hero = this.survival ? seats[0].id : undefined;
    this.roster = entries.map(({ id, name }) => ({ id, name }));
    this.match = new Match(entries, this.emit, Math.random, map, hero);
    const botIds = entries.slice(seats.length).map((e) => e.id);
    if (botIds.length > 0) this.bots = new Bots(this.match, botIds, this.emit, Math.random, map, this.level, hero);
    if (hero !== undefined) this.nights = new Nights(this.match, hero, map, this.emit, difficulty[this.level].beast);
    for (const seat of seats) {
      this.match.setMic(seat.id, this.mics.get(seat.id));
      this.sendLobby(seat);
    }
  }

  private update(dtMs: number) {
    if (this.phase === 'WAITING' && !this.isPrivate && this.fillAt && Date.now() >= this.fillAt) {
      this.filling = true;
      this.phase = 'COUNTDOWN';
      this.countdownEndsAt = Date.now() + cfg.countdownFullSec * 1000;
      this.broadcastLobby();
    }
    if (this.phase === 'COUNTDOWN' && Date.now() >= this.countdownEndsAt) this.startMatch();
    if (!this.match || this.match.phase === 'ENDED') return;

    const step = 1000 / net.tickRate;
    this.tickDebt = Math.min(this.tickDebt + dtMs, step * 5);
    while (this.tickDebt >= step) {
      this.tickDebt -= step;
      this.nights?.step();
      this.bots?.step();
      this.match.step();
      this.snapshotDebt += net.snapshotRate / net.tickRate;
      if (this.snapshotDebt >= 1) {
        this.snapshotDebt -= 1;
        for (const seat of this.seats.values()) {
          const snapshot = this.match.snapshotFor(seat.id);
          if (snapshot) seat.conn?.sendBytes('snapshot', encodeSnapshot(snapshot));
        }
      }
    }
  }
}
