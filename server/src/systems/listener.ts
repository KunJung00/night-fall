// "ผู้ฟัง" (SPEC 3.7): HIDDEN -> INVESTIGATE -> CHASE มีได้ครั้งละตัว
import { listener as cfg, net } from '@game/shared/config.ts';
import type { Point } from '@game/shared/map.ts';
import type { ListenerSnapshot } from '@game/shared/snapshot.ts';
import type { Navigation, Spot } from './navigation.ts';

export interface Prey {
  id: number;
  x: number;
  y: number;
  z: number;
  crouching: boolean;
}

const ticks = (sec: number) => Math.round(sec * net.tickRate);
const sameFloor = (a: { y: number }, b: { y: number }) => Math.abs(a.y - b.y) < 2;
const flat = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

export class Listener {
  state: 'HIDDEN' | 'INVESTIGATE' | 'CHASE' = 'HIDDEN';
  x = 0;
  y = 0;
  z = 0;
  power = { hp: cfg.repelDamage, chaseSpeed: cfg.chaseSpeed, damage: cfg.damage }; // โหมดเอาชีวิตรอดเพิ่มทุกคืน
  repels = 0; // ถูกยิงไล่ไปแล้วกี่ครั้ง
  history: { tick: number; x: number; y: number; z: number }[] = [];
  private yaw = 0;
  private moving = false;
  private hurt = 0;
  private readyTick = 0;
  private leaveTick = 0;
  private bornTick = 0;
  private attackTick = 0;
  private lostTick = 0;
  private repathTick = 0;
  private preyId = -1;
  private goal: Point = { x: 0, z: 0 };
  private route: Spot[] = [];

  constructor(
    private readonly nav: Navigation,
    private readonly rng: () => number,
  ) {}

  hear(at: Point, tick: number, prey: Prey[]): void {
    if (this.state === 'CHASE' || tick < this.readyTick) return;
    if (this.state === 'HIDDEN') this.appear(at, tick, prey);
    this.investigate(at, tick);
  }

  /** ไม่ตอบสนองเสียงจนถึง tick นี้ */
  rest(until: number): void {
    this.state = 'HIDDEN';
    this.history = [];
    this.readyTick = until;
  }

  /** ออกล่าทันที ไม่รอช่วงพัก */
  hunt(at: Point, tick: number, prey: Prey[]): void {
    this.readyTick = 0;
    this.hear(at, tick, prey);
  }

  private appear(at: Point, tick: number, prey: Prey[]): void {
    const clearance = (p: Point) => Math.min(...prey.map((q) => flat(p, q)));
    const open = this.nav.openPoints();
    const fit = open.filter((p) => {
      const d = flat(p, at);
      return d >= cfg.spawnMin && d <= cfg.spawnMax && clearance(p) >= cfg.spawnClearance;
    });
    // หาไม่ได้: จุดที่ไกลจากผู้เล่นทุกคนที่สุด
    const spot = fit.length > 0 ? fit[Math.floor(this.rng() * fit.length)] : open.reduce((a, b) => (clearance(b) > clearance(a) ? b : a));
    this.x = spot.x;
    this.y = spot.y;
    this.z = spot.z;
    this.hurt = 0;
    this.bornTick = tick;
    this.attackTick = 0;
    this.history = [];
  }

  private investigate(at: Point, tick: number): void {
    this.state = 'INVESTIGATE';
    this.goal = { x: at.x, y: at.y, z: at.z };
    this.route = this.nav.path(this, this.goal);
    this.leaveTick = tick + ticks(cfg.investigateSec);
  }

  private vanish(tick: number): void {
    this.state = 'HIDDEN';
    this.readyTick = tick + ticks(cfg.cooldownSec);
    this.history = [];
  }

  /** โดนยิง: ครบกำหนดแล้วถอยหาย */
  damage(amount: number, tick: number): void {
    if (this.state === 'HIDDEN') return;
    this.hurt += amount;
    if (this.hurt < this.power.hp) return;
    this.repels++;
    this.vanish(tick);
  }

  /** เดินหนึ่ง tick คืน id ของคนที่โดนจับ */
  step(tick: number, prey: Prey[]): number | null {
    if (this.state === 'HIDDEN') return null;
    let caught: number | null = null;
    this.moving = false;

    if (this.state === 'INVESTIGATE') {
      const near = prey
        .filter((p) => sameFloor(p, this) && flat(p, this) <= (p.crouching ? cfg.senseRadiusCrouched : cfg.senseRadius))
        .sort((a, b) => flat(a, this) - flat(b, this))[0];
      if (near) {
        this.state = 'CHASE';
        this.preyId = near.id;
        this.lostTick = tick + ticks(cfg.loseSec);
        this.repathTick = 0;
      } else if (tick >= this.leaveTick) {
        this.vanish(tick);
        return null;
      } else {
        const cycle = ((tick - this.bornTick) / net.tickRate) % (cfg.walkSec + cfg.listenSec);
        if (cycle < cfg.walkSec) this.walk(cfg.walkSpeed);
      }
    }

    if (this.state === 'CHASE') {
      const target = prey.find((p) => p.id === this.preyId);
      if (target) this.goal = { x: target.x, y: target.y, z: target.z };
      if (target && flat(target, this) <= cfg.loseDistance) this.lostTick = tick + ticks(cfg.loseSec);
      if (!target || tick >= this.lostTick) {
        this.investigate(this.goal, tick);
      } else {
        const distance = flat(target, this);
        if (distance <= cfg.attackRange && sameFloor(target, this)) {
          this.yaw = Math.atan2(target.x - this.x, target.z - this.z);
          if (tick >= this.attackTick) {
            this.attackTick = tick + ticks(cfg.attackIntervalSec);
            caught = target.id;
          }
        } else {
          if (tick >= this.repathTick) {
            this.route = this.nav.path(this, target);
            this.repathTick = tick + ticks(0.4);
          }
          this.walk(this.power.chaseSpeed);
        }
      }
    }

    this.history.push({ tick, x: this.x, y: this.y, z: this.z });
    if (this.history.length > net.tickRate) this.history.shift();
    return caught;
  }

  private walk(speed: number): void {
    let left = speed / net.tickRate;
    while (left > 0 && this.route.length > 0) {
      const next = this.route[0];
      const d = flat(next, this);
      if (d > 1e-6) this.yaw = Math.atan2(next.x - this.x, next.z - this.z);
      this.moving = true;
      if (d <= left) {
        this.x = next.x;
        this.y = next.y;
        this.z = next.z;
        this.route.shift();
      } else {
        this.x += ((next.x - this.x) / d) * left;
        this.y += ((next.y - this.y) / d) * left;
        this.z += ((next.z - this.z) / d) * left;
      }
      left -= d;
    }
  }

  snapshot(): ListenerSnapshot | null {
    if (this.state === 'HIDDEN') return null;
    return { x: this.x, y: this.y, z: this.z, yaw: this.yaw, chasing: this.state === 'CHASE', moving: this.moving };
  }
}
