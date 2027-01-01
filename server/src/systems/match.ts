// กติกาของหนึ่งรอบ ไม่ผูกกับ Colyseus เพื่อทดสอบง่ายและย้ายผู้ให้บริการได้ (SPEC ข้อ 10)
import * as config from '@game/shared/config.ts';
import { lookDirection, rayCylinder, rayPlayer, traceBullet, type BulletWall, type Vec3 } from '@game/shared/combat.ts';
import { map as defaultMap, type GameMap, type Point } from '@game/shared/map.ts';
import { Button, FIXED_DT, spawnState, sprinted, stepMovement, type Input, type MoveState } from '@game/shared/movement.ts';
import type { DeathMessage, FireMessage, Impact, ItemEntry, Phase, ResultMessage, ServerMessages, ShotMessage } from '@game/shared/messages.ts';
import type { Snapshot } from '@game/shared/snapshot.ts';
import { damageAt, modBit, modIds, spreadOf, statsOf, weapons, type ModId, type WeaponId } from '@game/shared/weapons.ts';
import { Listener } from './listener.ts';
import { Navigation } from './navigation.ts';

const { combat, items: itemCfg, jumpscare, noise, net, movement } = config;
const rules = config.match;
const ticks = (sec: number) => Math.round(sec * net.tickRate);
const MAX_QUEUE = 12;
const SPRINT_OUT = ticks(combat.sprintOutSec);
const HISTORY = ticks(net.maxRewindMs / 1000) + 2;
const SCARE_VARIANTS = 3;
const IMPACT_RADIUS = 15; // เห็นรอยกระสุนใกล้ตัวแม้ไม่ได้ยินปืน
const isMod = (kind: string): kind is ModId => (modIds as readonly string[]).includes(kind);
const round = (v: number) => Math.round(v * 100) / 100;
const triple = (v: Vec3): [number, number, number] => [round(v.x), round(v.y), round(v.z)];
let sharedNav: Navigation | undefined; // แมปเดียวกันทุกห้อง สร้างครั้งเดียว

export interface Player {
  id: number;
  name: string;
  move: MoveState;
  yaw: number;
  pitch: number;
  hp: number;
  weapon: WeaponId;
  mag: Record<WeaponId, number>;
  primary: WeaponId | null; // ปืนยาวที่เก็บมา ถือได้กระบอกเดียว
  reserve: number; // กระสุนสำรองของปืนยาว
  mods: number; // ของแต่งปืนที่มี ใช้กับทุกกระบอกที่ใส่ได้
  aim: number; // 0..1 ยกปืนเล็ง
  bloom: number; // องศาที่กระจายเพิ่มจากการยิงต่อเนื่อง
  sprintSeq: number; // input ล่าสุดที่วิ่ง
  equipUntilTick: number;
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
  nights?: number; // โหมดเอาชีวิตรอด: คืนที่ผ่านแล้ว
  private items: Item[] = [];
  private nextItemId = 1;
  private nextRevealTick = ticks(rules.quietBeforeRevealSec);

  constructor(
    entries: { id: number; name: string; at?: Point }[],
    private readonly emit: Emit,
    private readonly rng: () => number = Math.random,
    private readonly map: GameMap = defaultMap,
    private readonly hero?: number, // มีค่า = โหมดเอาชีวิตรอด: ยิงกันเองไม่เข้า และจบเมื่อคนนี้ตาย
  ) {
    this.listener = new Listener(map === defaultMap ? (sharedNav ??= new Navigation(map)) : new Navigation(map), rng);
    this.scareSpots = sampleOf(map.scareSpots, jumpscare.activePerRound, rng);
    sampleOf(map.rifleSpots, itemCfg.rifleCount + itemCfg.smgCount, rng).forEach((p, i) => {
      const kind = i < itemCfg.rifleCount ? 'rifle' : 'smg';
      this.addItem(kind, { y: 0, ...p }, weapons[kind].mag, weapons[kind].reserve);
    });
    sampleOf(map.medSpots, itemCfg.medCount + itemCfg.modCount * modIds.length, rng).forEach((p, i) =>
      this.addItem(i < itemCfg.medCount ? 'med' : modIds[(i - itemCfg.medCount) % modIds.length], { y: 0, ...p }));
    const taken = entries.flatMap((e) => e.at ?? []); // จุดที่จองไว้แล้ว (โหมดบอท) ห้ามสุ่มทับ
    const spawns = pickSpawns(map.spawns.filter((p) => !taken.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 3)), entries.length, rng);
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
        mag: { pistol: weapons.pistol.mag, rifle: 0, smg: 0 },
        primary: null,
        reserve: 0,
        mods: 0,
        aim: 0,
        bloom: 0,
        sprintSeq: -Infinity,
        equipUntilTick: 0,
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

  /** รับทีละอันหรือเป็นชุด (net.inputBatch) */
  queueInput(id: number, raw: unknown): void {
    if (Array.isArray(raw)) return raw.slice(0, MAX_QUEUE).forEach((one) => !Array.isArray(one) && this.queueInput(id, one));
    const p = this.players.get(id);
    const i = raw as Input;
    if (!p?.alive || ![i?.seq, i?.buttons, i?.yaw, i?.pitch].every(Number.isFinite)) return;
    if (p.inputs.length >= MAX_QUEUE) p.inputs.shift();
    p.inputs.push({ seq: i.seq >>> 0, buttons: i.buttons & 255, yaw: i.yaw, pitch: Math.max(-1.5, Math.min(1.5, i.pitch)) });
  }

  queueFire(id: number, raw: unknown): void {
    const p = this.players.get(id);
    const f = raw as FireMessage;
    if (!p?.alive || ![f?.seq, f?.renderTick, f?.yaw, f?.pitch].every(Number.isFinite)) return;
    if (p.fires.length < 4) p.fires.push(f);
  }

  reload(id: number): void {
    const p = this.players.get(id);
    if (!p?.alive || p.reloadUntilTick > 0 || p.healUntilTick > 0) return;
    const gun = statsOf(p.weapon, p.mods);
    if (p.mag[p.weapon] >= gun.mag || (p.weapon === p.primary && p.reserve === 0)) return;
    p.reloadUntilTick = this.tick + ticks(gun.reloadSec);
  }

  switchWeapon(id: number, slot: unknown): void {
    const p = this.players.get(id);
    const next = slot === 'sidearm' ? 'pistol' : slot === 'primary' ? p?.primary : null;
    if (p?.alive && next && next !== p.weapon) this.equip(p, next);
  }

  /** เปลี่ยนปืนในมือ: ล้างสถานะที่ค้างจากกระบอกเดิมทั้งหมด */
  private equip(p: Player, weapon: WeaponId): void {
    p.weapon = weapon;
    p.reloadUntilTick = 0;
    p.healUntilTick = 0;
    p.aim = 0;
    p.bloom = 0;
    p.nextShotTick = this.tick;
    p.equipUntilTick = this.tick + ticks(weapons[weapon].equipSec);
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
    const usable = (i: Item) =>
      i.kind === 'med' ? !p.hasMed
      : isMod(i.kind) ? !(p.mods & modBit(i.kind))
      : i.kind !== p.primary || p.reserve < weapons[i.kind].reserve;
    const item = this.items.filter((i) => usable(i) && distance(i) <= itemCfg.pickupRadius).sort((a, b) => distance(a) - distance(b))[0];
    if (!item) return;
    this.items = this.items.filter((i) => i !== item);
    if (item.kind === 'med') p.hasMed = true;
    else if (isMod(item.kind)) p.mods |= modBit(item.kind);
    else if (item.kind === p.primary) p.reserve = Math.min(weapons[item.kind].reserve, p.reserve + item.reserve + item.mag);
    else {
      this.dropPrimary(p, 0);
      p.primary = item.kind;
      // แม็กต่อความจุอาจตกแยกจากปืน: กระสุนเกินไปอยู่ในสำรอง
      p.mag[item.kind] = Math.min(item.mag, statsOf(item.kind, p.mods).mag);
      p.reserve = Math.min(weapons[item.kind].reserve, item.reserve + item.mag - p.mag[item.kind]);
      this.equip(p, item.kind);
    }
    this.emit('items', this.itemList());
  }

  private dropPrimary(p: Player, offset: number): void {
    if (p.primary) this.addItem(p.primary as Exclude<WeaponId, 'pistol'>, { ...p.move, x: p.move.x + offset }, p.mag[p.primary], p.reserve);
    p.primary = null;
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

  prey() {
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

  /** รุ่งสาง: คนเป็นได้เลือดเพิ่ม คนตายกลับมาที่จุดนี้ */
  recover(id: number, hp: number, at: Point): void {
    const p = this.players.get(id);
    if (!p) return;
    if (!p.alive) Object.assign(p, { alive: true, hp: 0, move: spawnState(at.x, at.z), inputs: [], fires: [], history: [], reloadUntilTick: 0, healUntilTick: 0 });
    p.hp = Math.min(combat.maxHp, p.hp + hp);
  }

  supply(kind: Item['kind'], at: Point): void {
    const gun = kind === 'rifle' || kind === 'smg' ? weapons[kind] : undefined;
    this.addItem(kind, { y: 0, ...at }, gun?.mag, gun?.reserve);
    this.emit('items', this.itemList());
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

    // คิดความเสียหายครบทุกคนก่อนแล้วค่อยตัดสินตาย เพื่อให้ยิงพร้อมกันแล้วเสมอได้ (SPEC 3.9)
    const damaged = new Map<Player, number | null>(); // ผู้โดน -> id คนยิงนัดปิด (null = ผู้ฟัง)
    const alive = this.alive;
    for (const p of alive) {
      const before = p.move;
      let sprinting = false;
      p.inputBudget = Math.min(p.inputBudget + 1, 4); // กันส่ง input ถี่เกินจริง (speed hack)
      // ปกติเดินทีละก้าวต่อ tick แม้ input มาเป็นชุด คนอื่นจึงเห็นเดินเรียบ ค้างมากค่อยเร่ง
      for (let done = 0; p.inputBudget >= 1 && p.inputs.length > 0 && (done === 0 || p.inputs.length > net.inputBatch); done++) {
        const input = p.inputs.shift()!;
        const next = stepMovement(p.move, input, this.map);
        if (sprinted(p.move, next)) {
          sprinting = true;
          p.sprintSeq = input.seq;
        }
        p.move = next;
        p.yaw = input.yaw;
        p.pitch = input.pitch;
        p.ack = input.seq;
        p.inputBudget--;
        const gun = statsOf(p.weapon, p.mods);
        const ready = p.reloadUntilTick === 0 && p.healUntilTick === 0;
        p.aim = Math.max(0, Math.min(1, p.aim + (input.buttons & Button.aim && ready ? 1 : -1) * (FIXED_DT / gun.adsSec)));
        // ยิงตรงจังหวะ input ที่คนยิงเห็น ท่าทางและตำแหน่งจึงตรงกับบนจอ
        this.fireReady(p, damaged);
      }
      this.fireReady(p, damaged);
      p.bloom = Math.max(0, p.bloom - statsOf(p.weapon, p.mods).spread.decay * FIXED_DT);
      p.history.push({ tick: this.tick, x: p.move.x, y: p.move.y, z: p.move.z, crouching: p.move.crouching });
      if (p.history.length > HISTORY) p.history.shift();
      if (p.reloadUntilTick > 0 && this.tick >= p.reloadUntilTick) {
        const need = statsOf(p.weapon, p.mods).mag - p.mag[p.weapon];
        const taken = p.weapon === p.primary ? Math.min(need, p.reserve) : need;
        p.mag[p.weapon] += taken;
        if (p.weapon === p.primary) p.reserve -= taken;
        p.reloadUntilTick = 0;
      }
      if (p.healUntilTick > 0 && this.tick >= p.healUntilTick) {
        p.hp = Math.min(combat.maxHp, p.hp + itemCfg.medHeal);
        p.hasMed = false;
        p.healUntilTick = 0;
      }
      if (sprinting) this.addNoise(p, noise.sprintPerSec / net.tickRate);
      else if (this.tick >= p.nextShotTick) this.addNoise(p, -noise.decayPerSec / net.tickRate);
      if (before.x !== p.move.x || before.z !== p.move.z) this.checkScare(p);
    }

    const caught = this.players.get(this.listener.step(this.tick, this.prey()) ?? -1);
    if (caught) {
      const wasStanding = caught.hp > 0;
      caught.hp = Math.max(0, caught.hp - this.listener.power.damage);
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
    const spot = this.scareSpots.findIndex((s, i) => !p.scared.has(i) && Math.hypot(s.x - p.move.x, s.z - p.move.z) <= jumpscare.radius && Math.abs((s.y ?? 0) - p.move.y) < 2);
    if (spot < 0) return;
    p.scared.add(spot);
    p.scareReadyTick = this.tick + ticks(jumpscare.cooldownSec);
    this.emit('jumpscare', { variant: Math.floor(this.rng() * SCARE_VARIANTS) }, p.id);
  }

  private fireReady(p: Player, damaged: Map<Player, number | null>): void {
    while (p.fires.length > 0 && p.fires[0].seq <= p.ack) this.shoot(p, p.fires.shift()!, damaged);
  }

  private shoot(p: Player, f: FireMessage, damaged: Map<Player, number | null>): void {
    const gun = statsOf(p.weapon, p.mods);
    const interval = (60 / gun.rpm) * net.tickRate;
    if (p.reloadUntilTick > 0 || p.healUntilTick > 0 || p.mag[p.weapon] <= 0 || this.tick < p.equipUntilTick) return;
    if (this.tick < p.nextShotTick - interval / 2) return; // เผื่อ jitter ครึ่งช่วง อัตราเฉลี่ยไม่เกินกำหนด
    if (f.seq - p.sprintSeq < SPRINT_OUT) return; // เครื่องผู้เล่นใช้กติกาเดียวกัน (game.ts)
    p.nextShotTick = Math.max(this.tick, p.nextShotTick) + interval;
    p.mag[p.weapon]--;
    this.addNoise(p, gun.noise);

    const move = p.move;
    const origin = { x: move.x, y: move.y + (move.crouching ? movement.crouchEyeHeight : movement.eyeHeight), z: move.z };
    // สุ่มการกระจายที่เซิร์ฟเวอร์เท่านั้น เครื่องผู้เล่นจึงเล็งชดเชยล่วงหน้าไม่ได้
    const cone = spreadOf(gun, { aim: p.aim, speed: Math.hypot(move.vx, move.vz), airborne: move.vy !== 0, crouching: move.crouching, bloom: p.bloom });
    const off = (cone * Math.PI * Math.sqrt(this.rng())) / 180;
    const turn = this.rng() * Math.PI * 2;
    const pitch = Math.max(-1.5, Math.min(1.5, f.pitch));
    const dir = lookDirection(f.yaw + (Math.cos(turn) * off) / Math.max(0.05, Math.cos(pitch)), pitch + Math.sin(turn) * off);
    p.bloom = Math.min(gun.spread.max, p.bloom + gun.spread.shot);
    const rewindTick = Math.max(this.tick - ticks(net.maxRewindMs / 1000), Math.min(this.tick, Math.round(f.renderTick)));

    const { end, walls } = traceBullet(origin, dir, combat.range, gun.penetration, this.map);
    let best = end;
    let target: Player | undefined;
    for (const other of this.players.values()) {
      if (other === p || !other.alive || this.hero !== undefined) continue;
      const past = other.history.find((h) => h.tick >= rewindTick) ?? { ...other.move };
      const distance = rayPlayer(origin, dir, past, past.crouching);
      if (distance < best) {
        best = distance;
        target = other;
      }
    }
    let beast = false;
    if (this.listener.state !== 'HIDDEN') {
      const past = this.listener.history.find((h) => h.tick >= rewindTick) ?? this.listener;
      const distance = rayCylinder(origin, dir, past, config.listener.height);
      if (distance < best) {
        best = distance;
        beast = true;
      }
    }
    this.announce(p, origin, dir, best, walls, beast || !!target);

    const energy = walls.reduce((left, w) => (w.distance < best ? w.energy : left), 1);
    const damage = damageAt(gun, best, energy);
    if (beast) {
      this.listener.damage(damage, this.tick);
      this.emit('hit', { shooter: p.id, target: 0 }, p.id);
    } else if (target) {
      const wasStanding = target.hp > 0;
      target.hp = Math.max(0, target.hp - damage);
      if (wasStanding) damaged.set(target, p.id);
      this.emit('hit', { shooter: p.id, target: target.id });
    }
  }

  /** บอกคนที่ควรได้ยินปืน และคนที่อยู่ใกล้จุดตกโดยไม่บอกว่ามาจากไหน */
  private announce(p: Player, origin: Vec3, dir: Vec3, end: number, walls: BulletWall[], flesh: boolean): void {
    const gun = statsOf(p.weapon, p.mods);
    const at = (d: number): Vec3 => ({ x: origin.x + dir.x * d, y: origin.y + dir.y * d, z: origin.z + dir.z * d });
    const impacts: Impact[] = walls.filter((w) => w.distance <= end).map((w) => ({ at: triple(at(w.distance)), normal: w.normal, surface: w.surface }));
    if (flesh) impacts.push({ at: triple(at(end)), normal: triple({ x: -dir.x, y: -dir.y, z: -dir.z }), surface: 'flesh' });
    const last = at(end);
    const full: ShotMessage = { id: p.id, weapon: p.weapon, quiet: !gun.flash, from: triple(origin), end: triple(last), impacts };
    for (const q of this.players.values()) {
      const heard = q === p || !q.alive || Math.hypot(q.move.x - origin.x, q.move.z - origin.z) <= gun.hearRadius;
      if (heard) this.emit('shot', full, q.id);
      else if (Math.hypot(q.move.x - last.x, q.move.z - last.z) <= IMPACT_RADIUS) this.emit('shot', { ...full, id: 0, from: null }, q.id);
    }
  }

  private kill(p: Player, killerId: number | null, cause: DeathMessage['cause']): void {
    p.alive = false;
    p.hp = 0;
    p.flashlight = false;
    if (p.primary || p.hasMed || p.mods) {
      this.dropPrimary(p, 0.4);
      if (p.hasMed) this.addItem('med', { ...p.move, x: p.move.x - 0.4 });
      modIds.forEach((id, i) => p.mods & modBit(id) && this.addItem(id, { ...p.move, x: p.move.x - 0.3 + i * 0.3, z: p.move.z + 0.5 }));
      this.emit('items', this.itemList());
    }
    p.hasMed = false;
    p.mods = 0;
    p.weapon = 'pistol';
    p.diedAtTick = this.tick;
    this.nextRevealTick = this.tick + ticks(rules.quietBeforeRevealSec);
    const killer = killerId === null ? undefined : this.players.get(killerId);
    if (killer) killer.kills++;
    this.emit('death', { target: p.id, killer: killerId, cause });
  }

  private checkEnd(): boolean {
    const alive = this.alive;
    if (this.hero !== undefined ? this.players.get(this.hero)?.alive : alive.length > 1) return false;
    this.finish(this.hero === undefined ? (alive[0]?.id ?? null) : null);
    return true;
  }

  finish(winner: number | null): void {
    this.phase = 'ENDED';
    const stats: ResultMessage['stats'] = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      kills: p.kills,
      survivedSec: Math.round((p.alive ? this.tick : p.diedAtTick) / net.tickRate),
    }));
    this.emit('result', { winner, stats, nights: this.nights });
  }

  private updateClock(): void {
    if (this.hero !== undefined) return; // นับเป็นคืน (nights.ts)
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
        weapon: p.weapon,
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
        weapon: me.weapon,
        primary: me.primary,
        mods: me.mods,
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
