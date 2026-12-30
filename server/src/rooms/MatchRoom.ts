import { Room, ServerError, type Client } from '@colyseus/core';
import { net, room as cfg, voice } from '@game/shared/config.ts';
import { ClientMessage, type JoinOptions, type LobbyMessage, type Phase } from '@game/shared/messages.ts';
import { encodeSnapshot } from '@game/shared/snapshot.ts';
import { map } from '@game/shared/map.ts';
import { withBots } from '../systems/bots.ts';
import { Match, type Emit } from '../systems/match.ts';

interface Seat {
  id: number;
  name: string;
  client: Client;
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

export class MatchRoom extends Room {
  maxClients = cfg.maxPlayers;
  maxMessagesPerSecond = 140; // input 30 + เสียง 25 + ยิง 10 เผื่อส่งเป็นก้อนหลังเน็ตสะดุด

  private isPrivate = false;
  private withBots = false;
  private displayName = ''; // roomName เป็นของ Colyseus
  private readonly mics = new Map<number, boolean>();
  private roster: { id: number; name: string }[] = [];
  private readonly seats = new Map<string, Seat>(); // sessionId -> ที่นั่ง
  private nextId = 1;
  private phase: Phase = 'WAITING';
  private countdownEndsAt = 0;
  private match?: Match;
  private tickDebt = 0;
  private snapshotDebt = 0;

  async onCreate(options: JoinOptions) {
    this.roomId = Array.from({ length: cfg.codeLength }, () => cfg.codeAlphabet[Math.floor(Math.random() * cfg.codeAlphabet.length)]).join('');
    this.patchRate = null; // ไม่ใช้ state sync ของ Colyseus ส่ง snapshot เอง
    this.withBots = options?.bots === true;
    this.isPrivate = this.withBots || options?.private === true;
    if (this.isPrivate) {
      this.displayName = cleanRoomName(options?.roomName);
      this.maxClients = cleanLimit(options?.maxPlayers);
    }
    if (this.withBots) this.maxClients = 1;
    if (this.isPrivate) await this.setPrivate(true);

    this.onMessage(ClientMessage.ready, (client) => {
      // ห้องบอทเริ่มทันทีที่เครื่องผู้เล่นพร้อมรับข้อความ
      if (this.withBots && this.phase === 'WAITING') this.startMatch();
      else this.sendLobby(client);
    });
    this.onMessage(ClientMessage.input, (client, m) => this.match?.queueInput(this.idOf(client), m));
    this.onMessage(ClientMessage.fire, (client, m) => this.match?.queueFire(this.idOf(client), m));
    this.onMessage(ClientMessage.reload, (client) => this.match?.reload(this.idOf(client)));
    this.onMessage(ClientMessage.flashlight, (client) => this.match?.toggleFlashlight(this.idOf(client)));
    this.onMessage(ClientMessage.switchWeapon, (client, m) => this.match?.switchWeapon(this.idOf(client), m));
    this.onMessage(ClientMessage.pickup, (client) => this.match?.pickup(this.idOf(client)));
    this.onMessage(ClientMessage.heal, (client) => this.match?.heal(this.idOf(client)));
    this.onMessage(ClientMessage.loud, (client) => this.match?.loud(this.idOf(client)));
    this.onMessage(ClientMessage.micStatus, (client, on) => {
      this.mics.set(this.idOf(client), on === true);
      this.match?.setMic(this.idOf(client), on);
    });
    this.onMessageBytes(ClientMessage.voice, (client: Client, bytes: Uint8Array) => this.relayVoice(this.idOf(client), bytes));
    this.onMessage(ClientMessage.startMatch, (client) => {
      if (this.isPrivate && this.phase === 'WAITING' && this.idOf(client) === this.hostId() && this.seats.size >= cfg.minPrivate) this.startMatch();
    });
    // บอกเพื่อนว่าพร้อมแล้ว ไม่บังคับการเริ่ม หัวหน้าห้องยังตัดสินใจเอง
    this.onMessage(ClientMessage.setReady, (client, on) => {
      const seat = this.seats.get(client.sessionId);
      if (!seat || !this.isPrivate || this.phase !== 'WAITING' || seat.ready === (on === true)) return;
      seat.ready = on === true;
      this.broadcastLobby();
    });

    // วัดเวลาเอง: เมื่อ patchRate เป็น null Colyseus มี timer อีกตัวเดิน clock ด้วย
    // dt ที่ส่งมาจึงขาดหาย เกมเดินช้ากว่า 30 ครั้ง/วินาที และผู้เล่นโดนดึงถอยหลัง
    let last = performance.now();
    this.setTimestep(() => {
      const now = performance.now();
      this.update(now - last);
      last = now;
    }, 1000 / net.tickRate);
  }

  onJoin(client: Client, options: JoinOptions) {
    const name = cleanName(options?.name);
    if (!name) throw new ServerError(400, 'invalid_name');
    if (this.phase !== 'WAITING' && this.phase !== 'COUNTDOWN') throw new ServerError(403, 'already_started');
    this.seats.set(client.sessionId, { id: this.nextId++, name, client, ready: false });
    this.updateCountdown();
    this.broadcastLobby();
  }

  onDrop(client: Client) {
    // Colyseus เรียกมาแม้ onJoin ปฏิเสธคนนี้ไปแล้ว และ promise ที่ไม่มีใครรับจะปิดทั้งเซิร์ฟเวอร์
    if (!this.seats.has(client.sessionId)) return;
    this.allowReconnection(client, cfg.reconnectSec).catch(() => {});
  }

  onReconnect(client: Client) {
    const seat = this.seats.get(client.sessionId);
    if (seat) seat.client = client;
    this.sendLobby(client);
  }

  onLeave(client: Client) {
    const seat = this.seats.get(client.sessionId);
    if (!seat) return;
    this.seats.delete(client.sessionId);
    this.match?.forfeit(seat.id);
    this.updateCountdown();
    this.broadcastLobby();
  }

  private idOf(client: Client): number {
    return this.seats.get(client.sessionId)?.id ?? -1;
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
    const packet = new Uint8Array(bytes.length + 2);
    packet[0] = id;
    packet[1] = dead ? 1 : 0;
    packet.set(bytes, 2);
    for (const seat of this.seats.values()) if (ids.includes(seat.id)) seat.client.sendBytes('voice', packet);
  }

  private sendLobby(client: Client) {
    const message: LobbyMessage = {
      code: this.roomId,
      isPrivate: this.isPrivate,
      yourId: this.idOf(client),
      hostId: this.hostId(),
      phase: this.match?.phase ?? this.phase,
      countdownSec: this.countdownSec(),
      roomName: this.displayName,
      maxPlayers: this.withBots ? cfg.maxPlayers : this.maxClients,
      players: this.match
        ? this.roster.map((p) => ({ ...p, ready: true }))
        : [...this.seats.values()].map((s) => ({ id: s.id, name: s.name, ready: s.ready || s.id === this.hostId() })),
    };
    client.send('lobby', message);
    if (this.match) client.send('items', this.match.itemList());
  }

  private broadcastLobby() {
    // ระหว่างเล่นไม่ต้องส่งรายชื่อใหม่ (เครื่องผู้เล่นเก็บชื่อไว้แล้ว)
    if (this.phase === 'WAITING' || this.phase === 'COUNTDOWN') for (const seat of this.seats.values()) this.sendLobby(seat.client);
  }

  /** ห้องอัตโนมัติ: เริ่มนับเมื่อครบขั้นต่ำ ยกเลิกเมื่อคนออกจนไม่ครบ */
  private updateCountdown() {
    if (this.isPrivate || (this.phase !== 'WAITING' && this.phase !== 'COUNTDOWN')) return;
    if (this.seats.size < cfg.minPublic) {
      this.phase = 'WAITING';
      return;
    }
    const full = this.seats.size >= cfg.maxPlayers;
    const endsAt = Date.now() + (full ? cfg.countdownFullSec : cfg.countdownSec) * 1000;
    if (this.phase === 'WAITING' || (full && endsAt < this.countdownEndsAt)) this.countdownEndsAt = endsAt;
    this.phase = 'COUNTDOWN';
  }

  private readonly emit: Emit = (type, payload, toId) => {
    if (toId !== undefined) {
      for (const seat of this.seats.values()) if (seat.id === toId) seat.client.send(type as never, payload as never);
      return;
    }
    this.broadcast(type as never, payload as never);
    if (type === 'result') {
      this.phase = 'ENDED';
      this.clock.setTimeout(() => this.disconnect(), cfg.resultSec * 1000);
    }
  };

  private startMatch() {
    this.phase = 'PLAYING';
    // ห้องส่วนตัวไม่ถูกจับคู่อยู่แล้ว ปล่อยไว้ให้ onJoin ตอบ already_started แทนที่จะปนกับห้องเต็ม
    if (!this.isPrivate) this.lock();
    const seats = [...this.seats.values()];
    const entries = this.withBots ? withBots(seats[0], map) : seats;
    this.roster = entries.map(({ id, name }) => ({ id, name }));
    this.match = new Match(entries, this.emit);
    for (const seat of seats) {
      this.match.setMic(seat.id, this.mics.get(seat.id));
      this.sendLobby(seat.client);
    }
  }

  private update(dtMs: number) {
    if (this.phase === 'COUNTDOWN' && Date.now() >= this.countdownEndsAt) this.startMatch();
    if (!this.match || this.match.phase === 'ENDED') return;

    const step = 1000 / net.tickRate;
    this.tickDebt = Math.min(this.tickDebt + dtMs, step * 5);
    while (this.tickDebt >= step) {
      this.tickDebt -= step;
      this.match.step();
      this.snapshotDebt += net.snapshotRate / net.tickRate;
      if (this.snapshotDebt >= 1) {
        this.snapshotDebt -= 1;
        for (const seat of this.seats.values()) {
          const snapshot = this.match.snapshotFor(seat.id);
          if (snapshot) seat.client.sendBytes('snapshot', encodeSnapshot(snapshot));
        }
      }
    }
  }
}
