// บอท: เล่นผ่านช่องทางเดียวกับผู้เล่น ส่งปุ่มกับนัดยิงเข้า Match และรู้เฉพาะข้อความที่ผู้เล่นคนนั้นจะได้รับ
// จึงติดกติกาเดียวกันหมด ทั้งความเร็ว การกระจายกระสุน จัมป์สแกร์ ผู้ฟัง และการเปิดเผยตำแหน่ง
import { lookDirection, rayWorld, type Vec3 } from '@game/shared/combat.ts';
import { bot as cfg, combat, difficulty, flashlight, items as itemCfg, listener as beastCfg, movement, net, room, survival, truce, voice, type Difficulty } from '@game/shared/config.ts';
import { map as defaultMap, type GameMap, type Point } from '@game/shared/map.ts';
import { speechVariants, type ItemEntry, type ServerMessages, type SpeechLine, type SpeechMessage } from '@game/shared/messages.ts';
import { Button } from '@game/shared/movement.ts';
import { modBit, modIds, statsOf, weapons, type ModId } from '@game/shared/weapons.ts';
import type { Emit, Match, Player } from './match.ts';
import { navMeshOf, type NavMesh, type Spot } from './navmesh.ts';

const NAMES = ['Kwan', 'Somsak', 'Nok', 'Phi Top', 'Mali', 'Lung Dam', 'Ploy', 'Chai', 'Boonmee', 'Fah', 'Krit', 'Jaew'];

interface Nature {
  reactionSec: number;
  aimError: number; // องศา
  aggression: number; // 0..1 โอกาสเดินเข้าหาเสียง
  stealth: number; // 0..1 โอกาสย่อ ซุ่ม และปิดไฟ
  nerve: number; // 0..1 โอกาสยิงสู้ผู้ฟังและไม่ร้อง
  chatty: number; // 0..1
  timid?: boolean; // ยอมพักรบเมื่อถูกทัก
}
// นิสัยสุ่มแจกทุกรอบ ผู้เล่นต้องสังเกตเอาเองว่าใครเป็นแบบไหน
const NATURES: Nature[] = [
  { reactionSec: 0.55, aimError: 3, aggression: 0.65, stealth: 0.15, nerve: 0.8, chatty: 0.5 }, // นักล่า
  { reactionSec: 0.65, aimError: 3.4, aggression: 0.25, stealth: 0.8, nerve: 0.6, chatty: 0.2 }, // นักซุ่ม
  { reactionSec: 0.9, aimError: 4.6, aggression: 0.15, stealth: 0.45, nerve: 0.1, chatty: 0.8, timid: true }, // ขี้กลัว
  { reactionSec: 1.1, aimError: 5.5, aggression: 0.4, stealth: 0.1, nerve: 0.35, chatty: 0.9 }, // มือใหม่
];

const TAU = Math.PI * 2;
const ticks = (sec: number) => Math.round(sec * net.tickRate);
const flat = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const heading = (a: Point, b: Point) => Math.atan2(b.x - a.x, b.z - a.z);
/** ผลต่างมุมในช่วง -π..π */
const turn = (from: number, to: number) => ((((to - from + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
const isMod = (kind: string): kind is ModId => (modIds as readonly string[]).includes(kind);
const eyeOf = (p: Player): Vec3 => ({ x: p.move.x, y: p.move.y + (p.move.crouching ? movement.crouchEyeHeight : movement.eyeHeight), z: p.move.z });

/** ผู้เล่นกับบอทจนครบ total จุดเกิดสุ่มเหมือนห้องปกติ */
export function withBots(players: { id: number; name: string }[], total: number = room.maxPlayers, rng: () => number = Math.random): { id: number; name: string; at?: Point }[] {
  const first = Math.max(...players.map((p) => p.id)) + 1;
  const pool = [...NAMES];
  const bots = Array.from({ length: Math.max(0, total - players.length) }, (_, i) => ({
    id: first + i,
    name: `Bot ${pool.splice(Math.floor(rng() * pool.length), 1)[0]}`,
  }));
  return [...players.map(({ id, name }) => ({ id, name })), ...bots];
}

/** โหมดเอาชีวิตรอด: ทั้งทีมเกิดด้วยกัน */
export function withAllies(player: { id: number; name: string }, map: GameMap = defaultMap, rng: () => number = Math.random) {
  const start = map.spawns[Math.floor(rng() * map.spawns.length)];
  const nav = navMeshOf(map);
  return withBots([player], survival.allies + 1, rng).map((p, i) => ({ ...p, at: i === 0 ? start : (nav.around(start, 3) ?? start) }));
}

interface Plan {
  kind: 'roam' | 'loot' | 'search' | 'flee' | 'wait' | 'follow';
  gait: 'walk' | 'sprint' | 'sneak';
  until: number;
  item?: number;
  face?: Point; // มองทางนี้ตอนรอ
}

/** สิ่งที่กำลังเล็งอยู่ id 0 = ผู้ฟัง */
interface Foe {
  id: number;
  x: number;
  y: number; // กลางลำตัว
  z: number;
  speed: number;
}

class Bot {
  private seq = 0;
  private yaw: number;
  private pitch = 0;
  private plan: Plan = { kind: 'wait', gait: 'walk', until: 0 };
  private route: Spot[] = [];
  private foe: Foe | null = null;
  private foeSince = 0;
  private lastSeen: { at: Point; tick: number } | null = null;
  private calmSince = 0;
  private aimOff = { yaw: 0, pitch: 0 };
  private aimOffUntil = 0;
  private burst = 0;
  private fireAt = 0;
  private strafe: -1 | 0 | 1 = 1;
  private strafeUntil = 0;
  private frozenUntil = 0;
  private curiousAt = 0; // สนใจเสียงใหม่ได้เมื่อไร
  private talkAt = 0;
  private reply: { line: SpeechLine; at: number } | null = null;
  private readonly flashes = new Map<number, number>(); // คนยิง -> tick ที่เห็นแสงปากกระบอก
  private readonly useless = new Set<number>(); // ของที่เดินไปแล้วเก็บไม่ได้
  private anchor: { x: number; z: number; tick: number };
  private stuck = 0;
  private readonly offset: number;
  private leader: number | null = null; // คนที่เดินตามและไม่ยิง
  private truceUntil = 0;
  private readonly grudges = new Set<number>(); // เคยผิดใจกัน ไม่พักรบซ้ำ

  constructor(
    private readonly me: Player,
    private readonly nature: Nature,
    private readonly match: Match,
    private readonly nav: NavMesh,
    private readonly map: GameMap,
    private readonly rng: () => number,
    private readonly speak: (id: number, line: SpeechLine, yell: boolean) => void,
    private readonly settleSec: number,
    private readonly hero?: number, // โหมดเอาชีวิตรอด: ทุกคนเป็นทีมเดียวกับคนนี้
  ) {
    if (hero !== undefined && hero !== me.id) this.leader = hero;
    this.yaw = me.yaw;
    this.offset = me.id % cfg.thinkTicks;
    this.anchor = { x: me.move.x, z: me.move.z, tick: 0 };
    this.talkAt = ticks(5 + rng() * 25);
  }

  private chance(p: number): boolean {
    return this.rng() < p;
  }
  private between(a: number, b: number): number {
    return a + (b - a) * this.rng();
  }

  step(): void {
    const { me, match } = this;
    if (!me.alive) return;
    if ((match.tick + this.offset) % cfg.thinkTicks === 0) this.think();
    const now = match.tick;
    let buttons = 0;
    if (now >= this.frozenUntil) buttons = this.foe && this.plan.kind !== 'flee' ? this.fight(this.foe) : this.travel();
    match.queueInput(me.id, { seq: ++this.seq, buttons, yaw: this.yaw, pitch: this.pitch });
    if (this.foe && now >= this.frozenUntil) this.shoot(this.foe);
  }

  // ---------- รับรู้ ----------

  /** ช่วงต้นรอบมัวหาของ ยังไม่ออกล่า ผู้เล่นจึงมีเวลาตั้งหลัก */
  private get settling(): boolean {
    return this.match.tick < ticks(this.settleSec);
  }

  private sees(at: Vec3, limit: number, lit: boolean): boolean {
    const eye = eyeOf(this.me);
    const distance = Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z);
    const off = Math.abs(turn(this.yaw, heading(eye, at)));
    if (off > (cfg.fovDeg * Math.PI) / 360 && distance > 1.5) return false;
    const torch = lit && this.me.flashlight && off <= (flashlight.angleDeg * Math.PI) / 360 ? flashlight.range : 0;
    if (distance > Math.max(limit, torch)) return false;
    const d = Math.max(distance, 1e-3);
    return rayWorld(eye, { x: (at.x - eye.x) / d, y: (at.y - eye.y) / d, z: (at.z - eye.z) / d }, this.map, d) >= d - 0.05;
  }

  private seesPlayer(p: Player): boolean {
    const { x, y, z, crouching } = p.move;
    const shining = p.flashlight || this.match.tick - (this.flashes.get(p.id) ?? -Infinity) < ticks(0.4);
    const limit = shining ? (this.settling ? cfg.sightSettling : cfg.sightLit) : crouching ? cfg.sightDarkCrouched : cfg.sightDark;
    return this.sees({ x, y: y + (crouching ? movement.crouchHeight : movement.height) * 0.6, z }, limit, true);
  }

  private foeOf(p: Player): Foe {
    const { x, y, z, vx, vz, crouching } = p.move;
    return { id: p.id, x, y: y + (crouching ? movement.crouchHeight : movement.height) * 0.6, z, speed: Math.hypot(vx, vz) };
  }

  private beastNear(): boolean {
    const l = this.match.listener;
    if (l.state === 'HIDDEN' || Math.abs(l.y - this.me.move.y) > 2) return false;
    const d = flat(l, this.me.move);
    return d < 6 || (d < cfg.beastSight && this.sees({ x: l.x, y: l.y + beastCfg.height / 2, z: l.z }, cfg.beastSight, true));
  }

  /** โหมดเอาชีวิตรอด: ยิงเมื่อเห็น ถอยเมื่อมันประชิด */
  private huntBeast(): boolean {
    const l = this.match.listener;
    if (l.state === 'HIDDEN' || !this.sees({ x: l.x, y: l.y + beastCfg.height / 2, z: l.z }, cfg.sightLit, true)) return false;
    if (flat(l, this.me.move) < 4.5 && l.state === 'CHASE') {
      if (this.plan.kind !== 'flee') {
        this.flee(l);
        this.plan.until = Math.min(this.plan.until, this.match.tick + ticks(1.5));
      }
    } else if (this.plan.kind !== 'flee' || this.match.tick >= this.plan.until) {
      if (this.foe === null) this.say('beast');
      this.plan = { kind: 'wait', gait: 'walk', until: 0 };
      this.route = [];
      this.engage({ id: 0, x: l.x, y: l.y + beastCfg.height / 2, z: l.z, speed: 3 });
    }
    return true;
  }

  // ---------- พักรบ ----------

  /** มีคนทักใกล้ ๆ คืน true ถ้ากลายเป็นพวกเดียวกัน */
  plead(p: Player): boolean {
    const { me, match } = this;
    if (this.leader !== null) return this.leader === p.id;
    if (!me.alive || !this.nature.timid || this.grudges.has(p.id) || match.phase !== 'PLAYING') return false;
    if (flat(p.move, me.move) > truce.radius || this.livingCount() <= 2 || !this.chance(truce.chance)) return false;
    this.leader = p.id;
    this.truceUntil = match.tick + ticks(this.between(truce.minSec, truce.maxSec));
    this.foe = null;
    this.route = [];
    this.plan = { kind: 'wait', gait: 'walk', until: match.tick + ticks(1), face: { ...p.move } };
    this.reply = { line: 'truce', at: match.tick + ticks(0.5) };
    this.talkAt = 0;
    return true;
  }

  private livingCount(): number {
    return [...this.match.players.values()].filter((p) => p.alive).length;
  }

  private keepTruce(): void {
    if (this.leader === null || this.hero !== undefined) return;
    const { match } = this;
    const friend = match.players.get(this.leader);
    if (!friend?.alive) {
      this.leader = null;
      return;
    }
    const last = this.livingCount() <= 2 || match.phase === 'OVERTIME';
    if (!last && match.tick < this.truceUntil) return;
    this.breakTruce();
    if (!last && this.chance(0.4)) return this.flee(friend.move); // แอบหนีไปเฉย ๆ
    // หักหลัง: พูดก่อนหนึ่งวินาที ให้คนที่ฟังอยู่มีโอกาสไหวตัว
    this.talkAt = 0;
    this.say('betray');
    this.frozenUntil = match.tick + ticks(1);
  }

  private breakTruce(): void {
    if (this.leader !== null) this.grudges.add(this.leader);
    this.leader = null;
    this.route = [];
  }

  private follow(): boolean {
    const friend = this.leader === null ? undefined : this.match.players.get(this.leader);
    if (!friend?.alive) return false;
    const me = this.me.move;
    const d = flat(friend.move, me) + Math.abs(friend.move.y - me.y) * 2;
    this.light(friend.flashlight);
    if (d > 4.5 && this.go('follow', d > 9 ? 'sprint' : 'walk', this.nav.around(friend.move, 1.5) ?? friend.move, 1.5)) return true;
    this.route = [];
    // หันหลังให้เพื่อน คอยดูรอบนอก
    this.plan = { kind: 'wait', gait: friend.move.crouching ? 'sneak' : 'walk', until: this.match.tick + ticks(0.7), face: { x: 2 * me.x - friend.move.x, z: 2 * me.z - friend.move.z } };
    return true;
  }

  private think(): void {
    const { me, match } = this;
    const now = match.tick;
    if (this.reply && now >= this.reply.at) {
      if (!this.foe) this.say(this.reply.line);
      this.reply = null;
    }

    this.keepTruce();
    const rivals = this.hero !== undefined ? [] : [...match.players.values()].filter((p) => p !== me && p.alive && p.id !== this.leader);
    const seen = rivals.filter((p) => this.seesPlayer(p)).sort((a, b) => flat(a.move, me.move) - flat(b.move, me.move));
    // ไม่สลับเป้าไปมาระหว่างยังเห็นคนเดิม
    const target = seen.find((p) => p.id === this.foe?.id) ?? seen[0];
    const beast = this.hero === undefined ? this.beastNear() : this.huntBeast();

    if (this.hero !== undefined) {
      if (!beast && this.foe) this.foe = null;
    } else if (beast) {
      const l = match.listener;
      if (this.plan.kind !== 'flee') {
        this.flee(l);
        this.say('beast', this.chance(0.5 * (1 - this.nature.nerve)));
      }
      const cornered = l.state === 'CHASE' && flat(l, me.move) < 9 && this.nature.nerve > 0.5;
      if (cornered && this.sees({ x: l.x, y: l.y + 1.2, z: l.z }, cfg.beastSight, true)) {
        this.engage({ id: 0, x: l.x, y: l.y + beastCfg.height / 2, z: l.z, speed: 3 });
        this.plan = { kind: 'wait', gait: 'walk', until: now }; // ยืนยิงไล่
        this.route = [];
      } else this.foe = null;
    } else if (target) {
      if (target.id !== this.foe?.id && this.chance(0.6)) this.say('spot');
      this.engage(this.foeOf(target));
      this.lastSeen = { at: { ...target.move }, tick: now };
      if (me.hp < 35 && this.nature.nerve < 0.5 && this.plan.kind !== 'flee') this.flee(target.move);
    } else if (this.foe) {
      this.foe = null;
      if (this.lastSeen && this.plan.kind !== 'flee') {
        if (this.chance(0.35)) this.say('lost');
        if (this.chance(0.3 + this.nature.aggression * 0.6)) this.search(this.lastSeen.at, 2);
        else this.hide(this.lastSeen.at);
      }
    } else this.listenSteps(rivals);

    if (this.foe || beast) this.calmSince = now;
    this.manageGun();
    if (this.foe) return;
    if (this.checkStuck() || this.planDone()) this.choosePlan();
    if (this.chance(0.006 * this.nature.chatty)) this.say('idle');
  }

  private engage(foe: Foe): void {
    if (this.foe?.id !== foe.id) {
      this.foeSince = this.match.tick;
      this.aimOffUntil = 0;
      this.burst = 0;
    }
    this.foe = foe;
  }

  private listenSteps(rivals: Player[]): void {
    for (const p of rivals) {
      const speed = Math.hypot(p.move.vx, p.move.vz);
      if (p.move.crouching || speed < 2) continue;
      const range = speed > movement.walkSpeed * 1.2 ? cfg.hearSprint : cfg.hearWalk;
      const d = flat(p.move, this.me.move);
      if (d < range && this.chance(0.35 * (1 - d / range))) return this.notice(p.move, 0.8);
    }
  }

  /** ได้ยินอะไรบางอย่าง: รู้ทิศคร่าว ๆ เท่านั้น ยิ่งไกลยิ่งคลาดเคลื่อน */
  notice(at: Point, interest: number): void {
    const now = this.match.tick;
    if (this.hero !== undefined || this.foe || this.plan.kind === 'flee' || now < this.curiousAt || this.settling) return;
    this.curiousAt = now + ticks(this.between(5, 10));
    const blur = flat(at, this.me.move) * 0.15;
    const guess = { x: at.x + this.between(-blur, blur), y: at.y, z: at.z + this.between(-blur, blur) };
    if (this.chance(0.5)) this.say('noise');
    if (this.chance(this.nature.aggression * interest)) this.search(guess, 1.5);
    else if (this.chance(this.nature.stealth)) this.hide(guess);
  }

  /** ข้อความเดียวกับที่ส่งให้ผู้เล่นคนนี้ */
  receive<K extends keyof ServerMessages>(type: K, payload: ServerMessages[K]): void {
    const { me, match } = this;
    const now = match.tick;
    if (!me.alive) return;
    if (type === 'shot') {
      const m = payload as ServerMessages['shot'];
      if (m.id === me.id || m.id === this.leader || !m.from) return;
      const at = { x: m.from[0], y: m.from[1] - movement.eyeHeight, z: m.from[2] };
      if (!m.quiet) this.flashes.set(m.id, now);
      this.notice(at, 0.9 - flat(at, me.move) / 60);
    } else if (type === 'hit') {
      const m = payload as ServerMessages['hit'];
      if (m.target !== me.id) return;
      if (m.shooter === this.leader) this.breakTruce();
      const yell = this.chance(0.12 * (1 - this.nature.nerve));
      if (yell || this.chance(0.15)) this.say('hurt', yell);
      if (m.shooter === 0 || this.foe) return;
      const flash = this.flashes.get(m.shooter);
      const shooter = match.players.get(m.shooter);
      // เห็นแสงปืนก็หันไปหา ไม่เห็นก็วิ่งหาที่หลบ
      if (shooter && flash !== undefined && now - flash < ticks(1)) this.plan = { kind: 'wait', gait: 'walk', until: now + ticks(1.5), face: { ...shooter.move } };
      else if (this.plan.kind !== 'flee') this.flee(me.move);
      this.route = this.plan.kind === 'flee' ? this.route : [];
    } else if (type === 'jumpscare') {
      this.frozenUntil = now + ticks(this.between(0.3, 0.8));
      const yell = !this.chance(this.nature.nerve * 0.6);
      if (yell) this.say('scare', true);
    } else if (type === 'reveal') {
      const others = (payload as ServerMessages['reveal']).positions.filter((p) => p.id !== me.id && p.id !== this.leader);
      const near = others.sort((a, b) => flat(a, me.move) - flat(b, me.move))[0];
      if (!near || this.foe || this.plan.kind === 'flee') return;
      const overtime = match.phase === 'OVERTIME';
      if (overtime ? this.plan.kind !== 'search' || this.chance(0.3) : this.chance(0.3 + this.nature.aggression * 0.5)) this.search(near, 1);
    } else if (type === 'phase') {
      if ((payload as ServerMessages['phase']).phase === 'OVERTIME' && this.chance(0.5)) this.answer('overtime');
    } else if (type === 'death') {
      const m = payload as ServerMessages['death'];
      if (m.killer === me.id && m.target !== me.id && this.chance(0.3 + this.nature.chatty * 0.5)) this.answer('kill');
    } else if (type === 'speech') {
      const m = payload as ServerMessages['speech'];
      this.hearVoice({ x: m.from[0], y: m.from[1], z: m.from[2] }, m.line !== 'reply'); // แยกไม่ออกว่าใครเลียนเสียง
    }
  }

  hearVoice(at: Point, answerable = true): void {
    if (!this.me.alive) return;
    if (answerable && !this.foe && this.chance(0.15 + this.nature.chatty * 0.3)) this.answer('reply');
    this.notice(at, 0.6);
  }

  // ---------- พูด ----------

  private say(line: SpeechLine, yell = false): void {
    const now = this.match.tick;
    if (!yell && now < this.talkAt) return;
    this.talkAt = now + ticks(cfg.talkGapSec * this.between(1, 2));
    this.speak(this.me.id, line, yell);
  }

  private answer(line: SpeechLine): void {
    this.reply ??= { line, at: this.match.tick + ticks(this.between(0.8, 2)) };
  }

  // ---------- ตัดสินใจ ----------

  private planDone(): boolean {
    const now = this.match.tick;
    if (now >= this.plan.until) return true;
    return this.plan.kind !== 'wait' && this.route.length === 0;
  }

  private go(kind: Plan['kind'], gait: Plan['gait'], to: Point, limitSec: number, item?: number): boolean {
    const route = this.nav.path(this.me.move, to);
    if (route.length === 0) return false;
    this.route = route;
    this.plan = { kind, gait, until: this.match.tick + ticks(limitSec), item };
    return true;
  }

  private search(at: Point, radius: number): void {
    const gait = this.chance(this.nature.stealth * 0.6) ? 'sneak' : this.chance(this.nature.aggression * 0.5) ? 'sprint' : 'walk';
    this.go('search', gait, this.nav.around(at, radius) ?? at, 20);
  }

  private hide(from: Point): void {
    this.route = [];
    this.plan = { kind: 'wait', gait: 'sneak', until: this.match.tick + ticks(this.between(2, 6)), face: from };
    this.light(false);
  }

  private flee(from: Point): void {
    const me = this.me.move;
    const options = Array.from({ length: 6 }, () => this.nav.around(me, 30)).filter((p): p is Spot => !!p);
    // ไกลจากภัย และไม่ต้องวิ่งสวนเข้าไปหา
    const score = (p: Spot) => flat(p, from) + 10 * Math.cos(turn(heading(from, me), heading(me, p)));
    const best = options.sort((a, b) => score(b) - score(a))[0];
    if (best) this.go('flee', 'sprint', best, this.between(4, 7));
  }

  private light(on: boolean): void {
    if (this.me.flashlight !== on) this.match.toggleFlashlight(this.me.id);
  }

  private wants(i: ItemEntry): boolean {
    const { me } = this;
    if (this.useless.has(i.id)) return false;
    if (i.kind === 'med') return !me.hasMed;
    if (isMod(i.kind)) return !(me.mods & modBit(i.kind));
    return i.kind === me.primary ? me.reserve < weapons[i.kind].reserve / 2 : !me.primary || me.reserve + me.mag[me.primary] === 0;
  }

  private choosePlan(): void {
    const { me, match, nature } = this;
    const now = match.tick;
    const calm = now - this.calmSince > ticks(3);
    if (this.plan.kind === 'loot' && this.plan.item !== undefined) {
      const had = match.itemList().length;
      match.pickup(me.id);
      if (match.itemList().length < had) this.chance(0.5) && this.say('loot');
      else this.useless.add(this.plan.item);
    }
    if (me.hasMed && calm && me.hp <= cfg.healBelow && me.healUntilTick === 0) {
      match.heal(me.id);
      this.say('heal');
      this.route = [];
      this.plan = { kind: 'wait', gait: 'sneak', until: now + ticks(itemCfg.medUseSec + 0.2) };
      return;
    }
    const friend = this.leader === null ? undefined : match.players.get(this.leader);
    const reach = friend ? 12 : cfg.lootRadius; // มีพวกแล้วไม่ทิ้งไปไกล
    const far = friend && flat(friend.move, me.move) > reach;
    const item = far ? undefined : match.itemList()
      .filter((i) => this.wants(i) && flat(i, me.move) < reach)
      .sort((a, b) => flat(a, me.move) - flat(b, me.move))[0];
    if (item && this.chance(0.8)) {
      this.light(this.chance(0.4 - nature.stealth * 0.35));
      if (this.go('loot', me.primary || this.chance(0.5) ? 'walk' : 'sprint', item, 40, item.id)) return;
      this.useless.add(item.id);
    }
    if (this.follow()) return;
    if (this.plan.kind !== 'wait' && this.chance(0.15 + nature.stealth * 0.45)) {
      this.light(false);
      this.route = [];
      this.plan = { kind: 'wait', gait: this.chance(nature.stealth) ? 'sneak' : 'walk', until: now + ticks(this.between(2, 4 + nature.stealth * 8)) };
      return;
    }
    const goal = this.nav.around(me.move, 45) ?? this.nav.anywhere();
    this.light(this.chance(0.45 - nature.stealth * 0.4));
    if (goal) this.go('roam', this.chance(nature.stealth * 0.3) ? 'sneak' : this.chance(0.12) ? 'sprint' : 'walk', goal, 40);
  }

  /** อยากเดินแต่ไม่ขยับ: กระโดดก่อน ไม่ได้ผลค่อยเปลี่ยนแผน */
  private checkStuck(): boolean {
    const now = this.match.tick;
    if (this.route.length === 0 || now < this.frozenUntil || flat(this.anchor, this.me.move) > 0.5) {
      this.anchor = { x: this.me.move.x, z: this.me.move.z, tick: now };
      this.stuck = 0;
      return false;
    }
    this.stuck = now - this.anchor.tick;
    if (this.stuck < ticks(2)) return false;
    this.anchor.tick = now;
    this.route = [];
    return true;
  }

  private manageGun(): void {
    const { me, match } = this;
    if (me.reloadUntilTick > 0 || me.healUntilTick > 0) return;
    const primaryLeft = me.primary ? me.mag[me.primary] + me.reserve : 0;
    if (me.primary && me.weapon !== me.primary && primaryLeft > 0) return match.switchWeapon(me.id, 'primary');
    const empty = me.mag[me.weapon] === 0;
    // ปืนยาวหมดแม็กกลางวงยิง หรือหมดเกลี้ยง: ชักปืนพก
    if (me.weapon === me.primary && empty && (me.reserve === 0 || (this.foe && me.mag.pistol > 0 && flat(this.foe, me.move) < 8))) {
      if (me.reserve === 0) match.switchWeapon(me.id, 'sidearm');
      else match.reload(me.id);
      return;
    }
    const low = me.mag[me.weapon] <= statsOf(me.weapon, me.mods).mag * 0.5;
    if (!empty && !(low && !this.foe && match.tick - this.calmSince > ticks(1.5))) return;
    match.reload(me.id);
    if (me.reloadUntilTick && this.chance(0.3)) this.say('reload');
  }

  // ---------- ลงมือ ----------

  private look(yaw: number, pitch: number, speed: number): void {
    const most = speed / net.tickRate;
    this.yaw += Math.max(-most, Math.min(most, turn(this.yaw, yaw) * 0.35));
    this.pitch += Math.max(-most, Math.min(most, (pitch - this.pitch) * 0.35));
  }

  /** ปุ่มเดินที่ใกล้ทิศนี้ที่สุดเมื่อเทียบกับทิศที่มอง */
  private press(direction: number): number {
    const k = ((Math.round(turn(this.yaw, direction) / (Math.PI / 4)) % 8) + 8) % 8;
    const { forward, right, back, left } = Button;
    return [forward, forward | right, right, back | right, back, back | left, left, forward | left][k];
  }

  private travel(): number {
    const me = this.me.move;
    const now = this.match.tick;
    const { gait, kind, face } = this.plan;
    while (this.route.length > 0 && flat(this.route[0], me) < 0.25) this.route.shift();
    const crouch = gait === 'sneak' ? Button.crouch : 0;
    const next = this.route[0];
    const sway = Math.sin((now + this.me.id * 97) / 28);
    if (!next) {
      this.look(face ? heading(me, face) + sway * 0.3 : this.yaw + sway * 0.25, 0, 3);
      return crouch;
    }
    const direction = heading(me, next);
    this.look(direction + (flat(next, me) > 3 ? sway * 0.3 : 0), 0, 6);
    // หมุนตัวให้พ้นก่อน ไม่ไถลตกทางแคบ
    if (Math.abs(turn(this.yaw, direction)) > 2 && kind !== 'flee') return crouch;
    const run = gait === 'sprint' && (this.me.move.stamina > 0.3 || kind === 'flee') ? Button.sprint : 0;
    return this.press(direction) | crouch | run | (this.stuck > ticks(1) ? Button.jump : 0);
  }

  private fight(foe: Foe): number {
    const now = this.match.tick;
    const me = this.me.move;
    const eye = eyeOf(this.me);
    // ระหว่างรอบคิด ตามเป้าที่ยังเห็นอยู่
    const live = this.match.players.get(foe.id);
    if (live?.alive) Object.assign(foe, this.foeOf(live));
    const distance = flat(foe, me);
    if (now >= this.aimOffUntil) {
      // มือสั่นมากตอนเพิ่งเห็นและเมื่อเป้าวิ่ง แล้วค่อยนิ่งลง
      const fresh = Math.max(0, 1 - (now - this.foeSince) / ticks(1.5));
      const error = ((this.nature.aimError * Math.PI) / 180) * (1 + fresh * 1.5 + foe.speed / 5);
      const wild = () => (this.rng() + this.rng() + this.rng() - 1.5) * 1.6;
      this.aimOff = { yaw: wild() * error, pitch: wild() * error * 0.6 };
      this.aimOffUntil = now + ticks(this.between(0.2, 0.45));
    }
    this.look(heading(me, foe) + this.aimOff.yaw, -Math.atan2(foe.y - eye.y, Math.max(0.1, distance)) + this.aimOff.pitch, 7);

    if (now >= this.strafeUntil) {
      this.strafe = this.chance(0.3) ? 0 : this.chance(0.5) ? 1 : -1;
      this.strafeUntil = now + ticks(this.between(0.4, 1.3));
    }
    const aim = distance > 10 && now - this.foeSince > ticks(0.3) ? Button.aim : 0;
    const close = foe.id !== 0 && this.nature.aggression > 0.4 && distance > 12 ? Button.forward : 0;
    const away = distance < 4 ? Button.back : 0;
    return aim | close | away | (this.strafe === 0 ? 0 : this.strafe > 0 ? Button.right : Button.left);
  }

  private shoot(foe: Foe): void {
    const { me, match } = this;
    const now = match.tick;
    if (now < this.foeSince + ticks(this.nature.reactionSec) || now < this.fireAt) return;
    if (me.mag[me.weapon] <= 0 || me.reloadUntilTick > 0 || me.healUntilTick > 0) return;
    const off = Math.abs(turn(this.yaw, heading(me.move, foe)));
    if (off > Math.max(0.09, movement.radius / Math.max(1, flat(foe, me.move)) * 2) || flat(foe, me.move) > combat.range) return;
    match.queueFire(me.id, { seq: this.seq, renderTick: now, yaw: this.yaw, pitch: this.pitch });
    const gun = statsOf(me.weapon, me.mods);
    const interval = (60 / gun.rpm) * net.tickRate;
    if (!gun.auto) this.fireAt = now + Math.round(interval * this.between(1.1, 2.4));
    else if (--this.burst > 0) this.fireAt = now + Math.ceil(interval);
    else {
      this.burst = Math.round(this.between(3, 6));
      this.fireAt = now + ticks(this.between(0.35, 0.8));
    }
  }
}

/** บอททุกตัวในห้อง */
export class Bots {
  private readonly bots = new Map<number, Bot>();
  private readonly voiceAt = new Map<number, number>();
  private readonly lights = new Map<number, { on: boolean; at: number[] }>();
  private readonly spoken: Pick<SpeechMessage, 'id' | 'line' | 'variant'>[] = []; // ประโยคที่ผู้ฟังจำไปเลียน
  private mimicAt = 0;

  /** ids = ผู้เล่นใน match ที่ให้บอทคุม ต้องเรียก loadRecast ก่อน */
  constructor(
    private readonly match: Match,
    ids: number[],
    private readonly emit: Emit,
    private readonly rng: () => number = Math.random,
    map: GameMap = defaultMap,
    level: Difficulty = 'normal',
    hero?: number,
  ) {
    const skill = difficulty[hero === undefined ? level : 'normal']; // เพื่อนร่วมทีมฝีมือคงที่ ความยากอยู่ที่ผู้ฟัง
    const nav = navMeshOf(map);
    const first = Math.floor(rng() * NATURES.length);
    ids.forEach((id, i) => {
      // บอทนับเป็นคนมีไมค์: เสียงพูดกับเสียงร้องเท่านั้นที่เรียกผู้ฟัง
      match.setMic(id, true);
      const base = NATURES[(first + i) % NATURES.length];
      const nature = { ...base, reactionSec: base.reactionSec * skill.slow, aimError: base.aimError * skill.wobble, aggression: Math.min(0.95, base.aggression * skill.bold) };
      this.bots.set(id, new Bot(match.players.get(id)!, nature, match, nav, map, rng, this.speak, skill.settleSec, hero));
    });
  }

  private readonly speak = (id: number, line: SpeechLine, yell: boolean) => {
    const { x, y, z } = this.match.players.get(id)!.move;
    const message: SpeechMessage = { id, line, variant: Math.floor(this.rng() * speechVariants), yell, from: [x, y, z] };
    if (!yell && this.spoken.push(message) > 12) this.spoken.shift();
    for (const to of this.match.voiceAudience(id).ids) this.emit('speech', message, to);
    if (yell) this.match.loud(id);
  };

  /** เรียกก่อน match.step ทุกครั้ง */
  step(): void {
    this.mimic();
    this.watchLights();
    for (const bot of this.bots.values()) bot.step();
  }

  /** ผู้ฟังที่เดินหาเหยื่ออยู่ เลียนประโยคที่บอทเคยพูด ล่อทั้งคนและบอทด้วยกัน */
  private mimic(): void {
    const { match, rng } = this;
    const l = match.listener;
    if (l.state !== 'INVESTIGATE') {
      this.mimicAt = match.tick + ticks(2 + rng() * 3);
      return;
    }
    if (match.tick < this.mimicAt || this.spoken.length === 0) return;
    this.mimicAt = match.tick + ticks(4 + rng() * 5);
    const { id, line, variant } = this.spoken[Math.floor(rng() * this.spoken.length)];
    const message: SpeechMessage = { id, line, variant, yell: false, from: [l.x, l.y, l.z] };
    for (const p of match.players.values()) if (p.alive && p.id !== id && flat(p.move, l) <= voice.silentRadius) this.emit('speech', message, p.id);
  }

  /** กะพริบไฟฉายรัว ๆ = ขอพักรบ สำหรับคนไม่มีไมค์ */
  private watchLights(): void {
    const now = this.match.tick;
    for (const p of this.match.players.values()) {
      if (!p.alive || this.bots.has(p.id)) continue;
      const light = this.lights.get(p.id);
      if (!light) {
        this.lights.set(p.id, { on: p.flashlight, at: [] });
        continue;
      }
      if (light.on === p.flashlight) continue;
      light.on = p.flashlight;
      light.at = [...light.at.filter((t) => now - t < ticks(truce.blinkSec)), now];
      if (light.at.length < truce.blinks) continue;
      light.at = [];
      for (const bot of this.bots.values()) bot.plead(p);
    }
  }

  /** ข้อความที่ห้องส่งออก บอทได้เฉพาะฉบับที่ถึงตัวเอง */
  receive<K extends keyof ServerMessages>(type: K, payload: ServerMessages[K], toId?: number): void {
    if (toId === undefined) for (const bot of this.bots.values()) bot.receive(type, payload);
    else this.bots.get(toId)?.receive(type, payload);
  }

  /** ผู้เล่นพูดออกไมค์: บอทในระยะได้ยิน เฟรมเสียงมาถี่จึงนับเป็นช่วง */
  hearVoice(id: number, audience: number[]): void {
    const speaker = this.match.players.get(id);
    if (!speaker?.alive || this.match.tick < (this.voiceAt.get(id) ?? 0)) return;
    this.voiceAt.set(id, this.match.tick + ticks(4));
    for (const to of audience) {
      const bot = this.bots.get(to);
      if (bot && !bot.plead(speaker)) bot.hearVoice(speaker.move);
    }
  }
}
