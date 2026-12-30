// กติกาของหนึ่งรอบ ไม่ผูกกับ Colyseus เพื่อทดสอบง่ายและย้ายผู้ให้บริการได้ (SPEC ข้อ 10)
import * as config from '@game/shared/config.ts';
import { lookDirection, rayCylinder, rayPlayer, rayWorld } from '@game/shared/combat.ts';
import { map as defaultMap, type GameMap, type Point } from '@game/shared/map.ts';
import { Button, spawnState, stepMovement, type Input, type MoveState } from '@game/shared/movement.ts';
import type { DeathMessage, FireMessage, ItemEntry, Phase, ResultMessage, ServerMessages, WeaponName } from '@game/shared/messages.ts';
import type { Snapshot } from '@game/shared/snapshot.ts';
import { Listener } from './listener.ts';
import { Navigation } from './navigation.ts';

const { combat, items: itemCfg, jumpscare, noise, net, movement } = config;
const rules = config.match;
const weapons = combat.weapons;
const ticks = (sec: number) => Math.round(sec * net.tickRate);
const MAX_QUEUE = 12;
const SCARE_VARIANTS = 3;
let sharedNav: Navigation | undefined; // แมปเดียวกันทุกห้อง สร้างครั้งเดียว

export interface Player {
  id: number;
  name: string;
  move: MoveState;
  yaw: number;
  pitch: number;
  hp: number;
  weapon: WeaponName;
  mag: Record<WeaponName, number>;
  hasRifle: boolean;
  reserve: number; // กระสุนสำรองของไรเฟิล
  hasMed: boolean;
  healUntilTick: number;
  micOn: boolean;
  noise: number;
  loudReadyTick: number;
  scareReadyTick: number;
  scared: Set<number>;
  alive: boolean;
  flashlight: boolean;
  kills: number;
  diedAtTick: number;
  inputs: Input[];
  inputBudget: number;
  ack: number;
  fires: FireMessage[];
  nextShotTick: number;
  reloadUntilTick: number;
  history: { tick: number; x: number; y: number; z: number; crouching: boolean }[];
}

export type Emit = <K extends keyof ServerMessages>(type: K, payload: ServerMessages[K], toId?: number) => void;

interface Item extends ItemEntry {
  mag: number;
  reserve: number;
}

function sampleOf<T>(list: T[], count: number, rng: () => number): T[] {
  const pool = [...list];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

export function pickSpawns(spawns: Point[], count: number, rng: () => number): Point[] {
  const pool = sampleOf(spawns, spawns.length, rng);
  const chosen: Point[] = [];
  for (const p of pool) {
    if (chosen.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= rules.spawnMinDistance)) chosen.push(p);
    if (chosen.length === count) return chosen;
  }
  // จุดที่ห่างพอไม่ครบ: เติมจากจุดที่เหลือ
  return [...chosen, ...pool.filter((p) => !chosen.includes(p))].slice(0, count);
}

export class Match {
  phase: Phase = 'PLAYING';
  tick = 0;
  readonly players = new Map<number, Player>();
  readonly listener: Listener;
  readonly scareSpots: Point[];
  private items: Item[] = [];
  private nextItemId = 1;
  private nextRevealTick = ticks(rules.quietBeforeRevealSec);

  constructor(
    entries: { id: number; name: string; at?: Point }[],
    private readonly emit: Emit,
    private readonly rng: () => number = Math.random,
    private readonly map: GameMap = defaultMap,
  ) {
    this.listener = new Listener(map === defaultMap ? (sharedNav ??= new Navigation(map)) : new Navigation(map), rng);
    this.scareSpots = sampleOf(map.scareSpots, jumpscare.activePerRound, rng);
    for (const p of sampleOf(map.rifleSpots, itemCfg.rifleCount, rng)) this.addItem('rifle', { ...p, y: 0 }, weapons.rifle.mag, weapons.rifle.reserve);
    for (const p of sampleOf(map.medSpots, itemCfg.medCount, rng)) this.addItem('med', { ...p, y: 0 });
    const spawns = pickSpawns(map.spawns, entries.length, rng);
    entries.forEach((e, i) => {
      const at = e.at ?? spawns[i];
      this.players.set(e.id, {
        id: e.id,
        name: e.name,
        move: spawnState(at.x, at.z),
        yaw: rng() * Math.PI * 2,
        pitch: 0,
        hp: combat.maxHp,
        weapon: 'pistol',
        mag: { pistol: weapons.pistol.mag, rifle: 0 },
        hasRifle: false,
        reserve: 0,
        hasMed: false,
        healUntilTick: 0,
        micOn: false,
        noise: 0,
        loudReadyTick: 0,
        scareReadyTick: 0,
        scared: new Set(),
        alive: true,
        flashlight: false,
        kills: 0,
        diedAtTick: 0,
        inputs: [],
        inputBudget: 0,
        ack: 0,
        fires: [],
        nextShotTick: 0,
        reloadUntilTick: 0,
        history: [],
      });
    });
  }

  private get alive(): Player[] {
    return [...this.players.values()].filter((p) => p.alive);
  }

  queueInput(id: number, raw: unknown): void {
    const p = this.players.get(id);
    const i = raw as Input;
    if (!p?.alive || ![i?.seq, i?.buttons, i?.yaw, i?.pitch].every(Number.isFinite)) return;
    if (p.inputs.length >= MAX_QUEUE) p.inputs.shift();
    p.inputs.push({ seq: i.seq >>> 0, buttons: i.buttons & 127, yaw: i.yaw, pitch: Math.max(-1.5, Math.min(1.5, i.pitch)) });
  }

  queueFire(id: number, raw: unknown): void {
    const p = this.players.get(id);
    const f = raw as FireMessage;
    if (!p?.alive || ![f?.seq, f?.renderTick, f?.yaw, f?.pitch].every(Number.isFinite)) return;
    if (p.fires.length < 4) p.fires.push(f);
  }

  reload(id: number): void {
    const p = this.players.get(id);
    if (!p?.alive || p.reloadUntilTick > 0 || p.healUntilTick > 0 || p.mag[p.weapon] === weapons[p.weapon].mag) return;
    if (p.weapon === 'rifle' && p.reserve === 0) return;
    p.reloadUntilTick = this.tick + ticks(weapons[p.weapon].reloadSec);
  }

  switchWeapon(id: number, raw: unknown): void {
    const p = this.players.get(id);
    if (!p?.alive || (raw !== 'pistol' && raw !== 'rifle') || raw === p.weapon || (raw === 'rifle' && !p.hasRifle)) return;
    p.weapon = raw;
    p.reloadUntilTick = 0;
    p.healUntilTick = 0;
  }

  heal(id: number): void {
    const p = this.players.get(id);
    if (!p?.alive || !p.hasMed || p.healUntilTick > 0 || p.hp >= combat.maxHp) return;
    p.reloadUntilTick = 0;
    p.healUntilTick = this.tick + ticks(itemCfg.medUseSec);
  }

  pickup(id: number): void {
    const p = this.players.get(id);
    if (!p?.alive) return;
    const distance = (i: Item) => Math.hypot(i.x - p.move.x, i.y - p.move.y, i.z - p.move.z);
    const usable = (i: Item) => (i.kind === 'med' ? !p.hasMed : !p.hasRifle || p.reserve < weapons.rifle.reserve);
    const item = this.items.filter((i) => usable(i) && distance(i) <= itemCfg.pickupRadius).sort((a, b) => distance(a) - distance(b))[0];
    if (!item) return;
    this.items = this.items.filter((i) => i !== item);
    if (item.kind === 'med') p.hasMed = true;
    else if (p.hasRifle) p.reserve = Math.min(weapons.rifle.reserve, p.reserve + item.reserve + item.mag);
    else {
      p.hasRifle = true;
      p.mag.rifle = item.mag;
      p.reserve = item.reserve;
      p.weapon = 'rifle';
      p.reloadUntilTick = 0;
      p.healUntilTick = 0;
    }
    this.emit('items', this.itemList());
  }

  private addItem(kind: Item['kind'], at: { x: number; y: number; z: number }, mag = 0, reserve = 0): void {
    this.items.push({ id: this.nextItemId++, kind, x: at.x, y: at.y, z: at.z, mag, reserve });
  }

  itemList(): ItemEntry[] {
    return this.items.map(({ id, kind, x, y, z }) => ({ id, kind, x, y, z }));
  }

  setMic(id: number, on: unknown): void {
    const p = this.players.get(id);
    if (!p) return;
    p.micOn = on === true;
    p.noise = 0;
  }

  /** ร้องดังจากไมค์: ใช้ตำแหน่งที่เซิร์ฟเวอร์รู้เท่านั้น */
  loud(id: number): void {
    const p = this.players.get(id);
    if (p?.alive && p.micOn) this.makeLoud(p);
  }

  private makeLoud(p: Player): void {
    if (this.phase === 'ENDED' || this.tick < p.loudReadyTick) return;
    p.loudReadyTick = this.tick + ticks(noise.micMinIntervalSec);
    this.listener.hear(p.move, this.tick, this.prey());
  }

  private addNoise(p: Player, amount: number): void {
    if (p.micOn) return;
    p.noise = Math.max(0, p.noise + amount);
    if (p.noise < noise.meterMax) return;
    p.noise = 0;
    this.makeLoud(p);
  }

  private prey() {
    return this.alive.map((p) => ({ id: p.id, x: p.move.x, y: p.move.y, z: p.move.z, crouching: p.move.crouching }));
  }

  /** คนที่ควรได้ยินเสียงของคนนี้: เป็นกับเป็นตามระยะ ตายกับตายทั้งแมป (SPEC 3.8) */
  voiceAudience(id: number): { ids: number[]; dead: boolean } {
    const from = this.players.get(id);
    if (!from || this.phase === 'ENDED') return { ids: [], dead: false };
    const ids = [...this.players.values()]
      .filter((p) => p !== from && p.alive === from.alive)
      .filter((p) => !from.alive || Math.hypot(p.move.x - from.move.x, p.move.z - from.move.z) <= config.voice.silentRadius)
      .map((p) => p.id);
    return { ids, dead: !from.alive };
  }

  toggleFlashlight(id: number): void {
    const p = this.players.get(id);
    if (p?.alive) p.flashlight = !p.flashlight;
  }

  /** ออกจากห้องหรือหลุดเกินเวลา: นับว่าตาย */
  forfeit(id: number): void {
    const p = this.players.get(id);
    if (!p?.alive || this.phase === 'ENDED') return;
    this.kill(p, null, 'left');
    this.checkEnd();
  }

  step(): void {
    if (this.phase === 'ENDED') return;
    this.tick++;

    for (const p of this.alive) {
      const before = p.move;
      let sprinting = false;
      p.inputBudget = Math.min(p.inputBudget + 1, 4); // กันส่ง input ถี่เกินจริง (speed hack)
      while (p.inputBudget >= 1 && p.inputs.length > 0) {
        const input = p.inputs.shift()!;
        const stamina = p.move.stamina;
        p.move = stepMovement(p.move, input, this.map);
        if (input.buttons & Button.sprint && p.move.stamina < stamina) sprinting = true;
        p.yaw = input.yaw;
        p.pitch = input.pitch;
        p.ack = input.seq;
        p.inputBudget--;
      }
      p.history.push({ tick: this.tick, x: p.move.x, y: p.move.y, z: p.move.z, crouching: p.move.crouching });
      if (p.history.length > ticks(1)) p.history.shift();
      if (p.reloadUntilTick > 0 && this.tick >= p.reloadUntilTick) {
        const size = weapons[p.weapon].mag;
        const taken = p.weapon === 'rifle' ? Math.min(size - p.mag.rifle, p.reserve) : size - p.mag.pistol;
        p.mag[p.weapon] += taken;
        if (p.weapon === 'rifle') p.reserve -= taken;
        p.reloadUntilTick = 0;
      }
      if (p.healUntilTick > 0 && this.tick >= p.healUntilTick) {
        p.hp = Math.min(combat.maxHp, p.hp + itemCfg.medHeal);
        p.hasMed = false;
        p.healUntilTick = 0;
      }
      if (sprinting) this.addNoise(p, noise.sprintPerSec / net.tickRate);
      else if (p.fires.length === 0) this.addNoise(p, -noise.decayPerSec / net.tickRate);
      if (before.x !== p.move.x || before.z !== p.move.z) this.checkScare(p);
    }

    // คิดความเสียหายครบทุกคนก่อนแล้วค่อยตัดสินตาย เพื่อให้ยิงพร้อมกันแล้วเสมอได้ (SPEC 3.9)
    const damaged = new Map<Player, number | null>(); // ผู้โดน -> id คนยิงนัดปิด (null = ผู้ฟัง)
    for (const p of this.alive) {
      while (p.fires.length > 0 && p.fires[0].seq <= p.ack) this.shoot(p, p.fires.shift()!, damaged);
    }
    const caught = this.players.get(this.listener.step(this.tick, this.prey()) ?? -1);
    if (caught) {
      const wasStanding = caught.hp > 0;
      caught.hp = Math.max(0, caught.hp - config.listener.damage);
      if (wasStanding) damaged.set(caught, null);
      this.emit('hit', { shooter: 0, target: caught.id });
    }
    for (const [target, shooterId] of damaged) {
      if (target.hp <= 0 && target.alive) this.kill(target, shooterId, shooterId === null ? 'listener' : 'player');
    }
    if (this.checkEnd()) return;
    this.updateClock();
  }

  private checkScare(p: Player): void {
    if (this.tick < p.scareReadyTick) return;
    const spot = this.scareSpots.findIndex((s, i) => !p.scared.has(i) && Math.hypot(s.x - p.move.x, s.z - p.move.z) <= jumpscare.radius);
    if (spot < 0) return;
    p.scared.add(spot);
    p.scareReadyTick = this.tick + ticks(jumpscare.cooldownSec);
    this.emit('jumpscare', { variant: Math.floor(this.rng() * SCARE_VARIANTS) }, p.id);
  }

  private shoot(p: Player, f: FireMessage, damaged: Map<Player, number | null>): void {
    const gun = weapons[p.weapon];
    const interval = (60 / gun.rpm) * net.tickRate;
    if (p.reloadUntilTick > 0 || p.healUntilTick > 0 || p.mag[p.weapon] <= 0) return;
    if (this.tick < p.nextShotTick - interval / 2) return; // เผื่อ jitter ครึ่งช่วง อัตราเฉลี่ยไม่เกินกำหนด
    p.nextShotTick = Math.max(this.tick, p.nextShotTick) + interval;
    p.mag[p.weapon]--;
    this.addNoise(p, p.weapon === 'rifle' ? noise.rifleShot : noise.pistolShot);
    for (const q of this.players.values()) {
      if (q !== p && Math.hypot(q.move.x - p.move.x, q.move.z - p.move.z) <= net.interestRadius)
        this.emit('shot', { id: p.id, weapon: p.weapon, x: p.move.x, y: p.move.y, z: p.move.z }, q.id);
    }

    const eye = p.move.crouching ? movement.crouchEyeHeight : movement.eyeHeight;
    const origin = { x: p.move.x, y: p.move.y + eye, z: p.move.z };
    const dir = lookDirection(f.yaw, f.pitch);
    const rewindTick = Math.max(this.tick - ticks(net.maxRewindMs / 1000), Math.min(this.tick, Math.round(f.renderTick)));

    let best = Math.min(combat.range, rayWorld(origin, dir, this.map));
    let target: Player | undefined;
    for (const other of this.alive) {
      if (other === p) continue;
      const past = other.history.find((h) => h.tick >= rewindTick) ?? { ...other.move };
      const distance = rayPlayer(origin, dir, past, past.crouching);
      if (distance < best) {
        best = distance;
        target = other;
      }
    }
    if (this.listener.state !== 'HIDDEN') {
      const past = this.listener.history.find((h) => h.tick >= rewindTick) ?? { x: this.listener.x, y: 0, z: this.listener.z };
      if (rayCylinder(origin, dir, past, config.listener.height) < best) {
        this.listener.damage(gun.damage, this.tick);
        this.emit('hit', { shooter: p.id, target: 0 }, p.id);
        return;
      }
    }
    if (!target) return;
    const wasStanding = target.hp > 0;
    target.hp = Math.max(0, target.hp - gun.damage);
    if (wasStanding) damaged.set(target, p.id);
    this.emit('hit', { shooter: p.id, target: target.id });
  }

  private kill(p: Player, killerId: number | null, cause: DeathMessage['cause']): void {
    p.alive = false;
    p.hp = 0;
    p.flashlight = false;
    if (p.hasRifle) this.addItem('rifle', { ...p.move, x: p.move.x + 0.4 }, p.mag.rifle, p.reserve);
    if (p.hasMed) this.addItem('med', { ...p.move, x: p.move.x - 0.4 });
    if (p.hasRifle || p.hasMed) this.emit('items', this.itemList());
    p.hasRifle = p.hasMed = false;
    p.weapon = 'pistol';
    p.diedAtTick = this.tick;
    this.nextRevealTick = this.tick + ticks(rules.quietBeforeRevealSec);
    const killer = killerId === null ? undefined : this.players.get(killerId);
    if (killer) killer.kills++;
    this.emit('death', { target: p.id, killer: killerId, cause });
  }

  private checkEnd(): boolean {
    const alive = this.alive;
    if (alive.length > 1) return false;
    this.phase = 'ENDED';
    const stats: ResultMessage['stats'] = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      kills: p.kills,
      survivedSec: Math.round((p.alive ? this.tick : p.diedAtTick) / net.tickRate),
    }));
    this.emit('result', { winner: alive[0]?.id ?? null, stats });
    return true;
  }

  private updateClock(): void {
    if (this.phase === 'PLAYING' && this.tick >= ticks(rules.durationSec)) {
      this.phase = 'OVERTIME';
      this.nextRevealTick = this.tick;
      this.emit('phase', { phase: this.phase, countdownSec: 0 });
    }
    if (this.tick < this.nextRevealTick) return;
    // ต่อเวลา: ส่งทุกวินาที = เห็นตลอด
    const overtime = this.phase === 'OVERTIME';
    const durationSec = overtime ? 1.2 : rules.revealSec;
    this.nextRevealTick = this.tick + ticks(overtime ? 1 : rules.revealEverySec);
    this.emit('reveal', {
      positions: this.alive.map((p) => ({ id: p.id, x: p.move.x, y: p.move.y, z: p.move.z })),
      durationSec,
    });
  }

  snapshotFor(id: number): Snapshot | undefined {
    const me = this.players.get(id);
    if (!me) return;
    const others = [...this.players.values()]
      // คนตายดูได้ทั้งแมป คนเป็นได้เฉพาะในระยะ
      .filter((p) => p !== me && (!me.alive || Math.hypot(p.move.x - me.move.x, p.move.z - me.move.z) <= net.interestRadius))
      .map((p) => ({
        id: p.id,
        x: p.move.x,
        y: p.move.y,
        z: p.move.z,
        yaw: p.yaw,
        pitch: p.pitch,
        alive: p.alive,
        crouching: p.move.crouching,
        flashlight: p.flashlight,
        rifle: p.weapon === 'rifle',
      }));
    const beast = this.listener.snapshot();
    const near = beast && (!me.alive || Math.hypot(beast.x - me.move.x, beast.z - me.move.z) <= net.interestRadius);
    return {
      tick: this.tick,
      ack: me.ack,
      secondsLeft: Math.max(0, Math.ceil(rules.durationSec - this.tick / net.tickRate)),
      aliveCount: this.alive.length,
      self: {
        ...me.move,
        hp: me.hp,
        ammo: me.mag[me.weapon],
        alive: me.alive,
        flashlight: me.flashlight,
        reloading: me.reloadUntilTick > 0,
        rifle: me.weapon === 'rifle',
        hasRifle: me.hasRifle,
        hasMed: me.hasMed,
        healing: me.healUntilTick > 0,
        reserve: me.reserve,
        noise: me.noise,
      },
      others,
      listener: near ? beast : null,
    };
  }
}
