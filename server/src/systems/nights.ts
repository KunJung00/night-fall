// โหมดเอาชีวิตรอด: ผู้ฟังออกล่าทีมทุกคืน ยิงไล่สำเร็จจึงรุ่งสาง คืนถัดไปมันอึด ไว และแรงขึ้น
import { listener as beast, net, survival as cfg } from '@game/shared/config.ts';
import type { GameMap } from '@game/shared/map.ts';
import type { NightMessage } from '@game/shared/messages.ts';
import type { Emit, Match } from './match.ts';

const ticks = (sec: number) => Math.round(sec * net.tickRate);

export class Nights {
  private night = 0;
  private resting = true;
  private nextAt = ticks(cfg.prepSec);
  private lureAt = 0;
  private repels = 0;

  constructor(
    private readonly match: Match,
    private readonly hero: number,
    private readonly map: GameMap,
    private readonly emit: Emit,
    private readonly strength = 1,
    private readonly rng: () => number = Math.random,
  ) {
    match.nights = 0;
    match.listener.rest(this.nextAt);
  }

  get message(): NightMessage {
    return { night: this.resting ? this.night + 1 : this.night, dawn: this.resting, total: cfg.nights };
  }

  /** เรียกก่อน match.step ทุกครั้ง */
  step(): void {
    const { match } = this;
    const { listener, tick } = match;
    if (match.phase === 'ENDED') return;
    if (this.resting) {
      if (tick >= this.nextAt) this.fall();
    } else if (listener.repels > this.repels) this.rise();
    else if (tick >= this.lureAt) {
      this.lureAt = tick + ticks(cfg.lureSec);
      this.lure();
    }
  }

  private fall(): void {
    this.night++;
    this.resting = false;
    const harder = this.night - 1;
    this.match.listener.power = {
      hp: Math.round(beast.repelDamage * (1 + harder * cfg.hpPerNight) * this.strength),
      chaseSpeed: Math.min(cfg.maxChaseSpeed, cfg.chaseSpeed + harder * cfg.speedPerNight),
      damage: Math.round((cfg.damage + harder * cfg.damagePerNight) * this.strength),
    };
    this.repels = this.match.listener.repels;
    this.lureAt = this.match.tick + ticks(cfg.lureSec);
    this.lure();
    this.emit('night', this.message);
  }

  /** มันรู้ว่าทีมอยู่แถวไหนเสมอ ซ่อนจนหมดคืนไม่ได้ */
  private lure(): void {
    const { match } = this;
    const alive = [...match.players.values()].filter((p) => p.alive);
    const prey = alive[Math.floor(this.rng() * alive.length)];
    if (prey) match.listener.hunt(prey.move, match.tick, match.prey());
  }

  private rise(): void {
    const { match, map, rng } = this;
    match.nights = this.night;
    if (this.night >= cfg.nights) return match.finish(this.hero);
    this.resting = true;
    this.nextAt = match.tick + ticks(cfg.dawnSec);
    match.listener.rest(this.nextAt);
    const hero = match.players.get(this.hero)!.move;
    const near = [...map.spawns].sort((a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z))[0];
    for (const p of match.players.values()) match.recover(p.id, p.alive ? cfg.dawnHeal : cfg.reviveHp, near);
    const pick = <T>(list: T[]) => list[Math.floor(rng() * list.length)];
    for (let i = 0; i < cfg.medsPerNight && map.medSpots.length > 0; i++) match.supply('med', pick(map.medSpots));
    if (map.rifleSpots.length > 0) match.supply(rng() < 0.5 ? 'rifle' : 'smg', pick(map.rifleSpots));
    this.emit('night', this.message);
  }
}
