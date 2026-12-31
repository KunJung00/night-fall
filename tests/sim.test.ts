import { describe, expect, it } from 'vitest';
import { lookDirection, rayPlayer, rayWorld, traceBullet, wallsBetween } from '@game/shared/combat.ts';
import { combat, items, movement, net } from '@game/shared/config.ts';
import { bottomOf, map as realMap, topOf, type Box, type GameMap } from '@game/shared/map.ts';
import { Button, spawnState, stepMovement, surfaceUnder, type MoveState } from '@game/shared/movement.ts';
import { damageAt, modBit, spreadOf, statsOf, weaponIds, weapons } from '@game/shared/weapons.ts';
import { Match } from '../server/src/systems/match.ts';
import { Navigation } from '../server/src/systems/navigation.ts';

const world = (...boxes: Box[]): GameMap => ({ size: 120, boxes, spawns: [{ x: 0, z: 0 }, { x: 0, z: 10 }], rifleSpots: [], medSpots: [], scareSpots: [] });
const walk = (s: MoveState, map: GameMap, sec: number, buttons: number, yaw = 0) => {
  for (let i = 0; i < Math.round(sec * net.tickRate); i++) s = stepMovement(s, { seq: i, buttons, yaw, pitch: 0 }, map);
  return s;
};

describe('อาวุธ', () => {
  it('ทุกกระบอกใช้อย่างน้อย 6 นัดเสมอ แม้ระยะเผาขนและใส่ของแต่งครบ', () => {
    for (const id of weaponIds) for (let mask = 0; mask < 8; mask++) expect(Math.ceil(combat.maxHp / damageAt(statsOf(id, mask), 0))).toBeGreaterThanOrEqual(6);
  });

  it('สามบทบาทไม่ทับกัน: SMG ชนะประชิด ไรเฟิลชนะระยะกลาง', () => {
    const ttk = (id: (typeof weaponIds)[number], d: number) => (Math.ceil(combat.maxHp / damageAt(weapons[id], d)) - 1) * (60 / weapons[id].rpm);
    expect(ttk('smg', 5)).toBeLessThan(ttk('rifle', 5));
    expect(ttk('rifle', 25)).toBeLessThan(ttk('smg', 25));
    expect(ttk('pistol', 5)).toBeGreaterThan(ttk('rifle', 5));
  });

  it('ของแต่งมีผลเฉพาะปืนที่ใส่ได้', () => {
    expect(statsOf('pistol', modBit('extmag')).mag).toBe(weapons.pistol.mag);
    expect(statsOf('rifle', modBit('extmag')).mag).toBe(45);
    expect(statsOf('smg', modBit('suppressor'))).toMatchObject({ flash: false, hearRadius: 25 });
  });

  it('เล็งแม่นกว่ายิงจากสะโพก วิ่งและลอยแย่กว่ายืน', () => {
    const at = (o: object) => spreadOf(weapons.rifle, { aim: 0, speed: 0, airborne: false, crouching: false, bloom: 0, ...o });
    expect(at({ aim: 1 })).toBeLessThan(at({}));
    expect(at({ speed: 3.5 })).toBeGreaterThan(at({}));
    expect(at({ airborne: true })).toBeGreaterThan(at({ speed: 3.5 }));
  });
});

describe('กระสุน', () => {
  const plank = (d: number, kind = 'shed'): Box => ({ kind, x: 0, z: 5, w: 4, d, h: 3 });
  const eye = { x: 0, y: 1.5, z: 0 };
  const ahead = lookDirection(0, 0);

  it('ไม่ข้ามผนังบางมาก และทะลุได้ตามชนิดปืนกับวัสดุ', () => {
    expect(traceBullet(eye, ahead, 60, 0.4, world(plank(0.001, 'car'))).walls).toHaveLength(1);
    const through = traceBullet(eye, ahead, 60, weapons.rifle.penetration, world(plank(0.4)));
    expect(through.end).toBe(60);
    expect(through.walls[0].energy).toBeCloseTo(0.4, 5);
    expect(traceBullet(eye, ahead, 60, weapons.pistol.penetration, world(plank(0.4))).end).toBeCloseTo(4.8);
    expect(traceBullet(eye, ahead, 60, weapons.rifle.penetration, world(plank(0.4, 'house'))).end).toBeCloseTo(4.8);
  });

  it('ยิงจากชั้นบนลงมาโดนหัว', () => {
    const dir = lookDirection(0, 1.45);
    expect(rayPlayer({ x: 0, y: 5, z: -0.35 }, dir, { x: 0, y: 0, z: 0 }, false)).toBeLessThan(4);
  });

  it('ดัชนีพื้นที่ให้ผลตรงกับการไล่ทุกกล่อง', () => {
    const slow = (o: typeof eye, d: typeof eye) => {
      let best = d.y < 0 ? -o.y / d.y : Infinity;
      for (const b of realMap.boxes) {
        let [a, c] = [0, Infinity];
        for (const [p, v, lo, hi] of [[o.x, d.x, b.x - b.w / 2, b.x + b.w / 2], [o.y, d.y, bottomOf(b), topOf(b)], [o.z, d.z, b.z - b.d / 2, b.z + b.d / 2]]) {
          a = Math.max(a, Math.min((lo - p) / v, (hi - p) / v));
          c = Math.min(c, Math.max((lo - p) / v, (hi - p) / v));
        }
        if (a <= c) best = Math.min(best, a);
      }
      return best;
    };
    for (let i = 0; i < 3000; i++) {
      const o = { x: Math.random() * 110 - 55, y: Math.random() * 5, z: Math.random() * 110 - 55 };
      const d = lookDirection(Math.random() * 7, Math.random() * 2 - 1);
      const [fast, exact] = [rayWorld(o, d, realMap), slow(o, d)];
      if (fast !== exact) expect(fast).toBeCloseTo(exact, 6);
    }
  });

  it('กำแพงบังเสียง แต่ต้นไม้ไม่บัง', () => {
    expect(wallsBetween(eye, { x: 0, y: 1.5, z: 10 }, world(plank(0.4)))).toBe(1);
    expect(wallsBetween(eye, { x: 0, y: 1.5, z: 10 }, world(plank(0.4, 'tree')))).toBe(0);
    expect(wallsBetween(eye, { x: 0, y: 1.5, z: 4 }, world(plank(0.4)))).toBe(0);
  });
});

describe('การเคลื่อนที่', () => {
  it('เร่งและหยุดไว แต่ไม่ทันที', () => {
    const one = walk(spawnState(0, 0), world(), 1 / net.tickRate, Button.forward);
    expect(one.vz).toBeGreaterThan(0);
    expect(one.vz).toBeLessThan(movement.walkSpeed);
    const run = walk(one, world(), 0.5, Button.forward);
    expect(run.vz).toBeCloseTo(movement.walkSpeed, 5);
    expect(walk(run, world(), 0.2, 0).vz).toBe(0);
  });

  it('เล็งแล้ววิ่งไม่ได้', () => {
    const s = walk(spawnState(0, 0), world(), 1, Button.forward | Button.sprint | Button.aim);
    expect(s.stamina).toBe(1);
    expect(s.vz).toBeCloseTo(movement.walkSpeed * movement.aimSpeed, 5);
  });

  it('ขึ้นชั้นสองได้ทั้งสองบันได เดินลงได้ และไม่ทะลุพื้น', () => {
    const up = walk(spawnState(-0.8, 5), realMap, 2.2, Button.forward, -Math.PI / 2);
    expect(up.y).toBeCloseTo(3, 3);
    expect(walk(up, realMap, 1, 0).y).toBeCloseTo(3, 3);
    expect(walk(up, realMap, 2.4, Button.forward, Math.PI / 2).y).toBeLessThan(0.1);
    expect(walk(spawnState(9.2, -9.5), realMap, 2.1, Button.forward).y).toBeCloseTo(3, 3);
    expect(surfaceUnder(up, realMap)).toBe('wood');
    expect(surfaceUnder(spawnState(0, -20), realMap)).toBe('dirt');
  });

  it('กระโดดใต้ฝ้าไม่ทะลุ และลุกยืนใต้ของเตี้ยไม่ได้', () => {
    const low = world({ kind: 'floor', x: 0, z: 0, w: 6, d: 6, y: 1.9, h: 0.2 });
    let s = spawnState(0, 0);
    let top = 0;
    for (let i = 0; i < 40; i++) {
      s = stepMovement(s, { seq: i, buttons: Button.jump, yaw: 0, pitch: 0 }, low);
      top = Math.max(top, s.y);
    }
    expect(top).toBeCloseTo(0.2, 5);
    const crawl = world({ kind: 'floor', x: 0, z: 0, w: 6, d: 6, y: 1.3, h: 0.2 });
    expect(walk({ ...spawnState(0, 0), crouching: true }, crawl, 0.5, 0).crouching).toBe(true);
  });

  it('ปีนหน้าต่างด้วยการกระโดดแล้วย่อได้', () => {
    let s = spawnState(4.5, -8);
    s = walk(s, realMap, 0.3, Button.forward);
    s = walk(s, realMap, 1.6, Button.forward | Button.jump | Button.crouch);
    expect(s.z).toBeGreaterThan(-5.8);
  });
});

describe('แมปจริง', () => {
  const nav = new Navigation(realMap);

  it('ผู้ฟังขึ้นชั้นสองได้ทั้งสองทาง', () => {
    for (const from of [{ x: -7, z: 0 }, { x: 20, z: -20 }]) {
      const route = nav.path(from, { x: 5, y: 3, z: 0 });
      expect(route.at(-1)!.y).toBe(3);
      for (let i = 1; i < route.length; i++) expect(Math.abs(route[i].y - route[i - 1].y)).toBeLessThanOrEqual(1);
    }
  });

  it('ทุกจุดเกิดและจุดของเดินถึงได้ และไม่จมอยู่ในกล่อง', () => {
    for (const p of [...realMap.spawns, ...realMap.rifleSpots, ...realMap.medSpots, ...realMap.scareSpots]) {
      const y = p.y ?? 0;
      const inside = realMap.boxes.filter((b) => b.kind !== 'floor' && Math.abs(p.x - b.x) < b.w / 2 + 0.35 && Math.abs(p.z - b.z) < b.d / 2 + 0.35 && topOf(b) > y + 0.1 && bottomOf(b) < y + 1.7);
      expect(inside, JSON.stringify(p)).toEqual([]);
      const end = nav.path({ x: 0, z: -20 }, p).at(-1)!;
      expect(Math.hypot(end.x - p.x, end.z - p.z, end.y - y)).toBeLessThan(items.pickupRadius);
    }
  });
});

describe('กติกาการยิง', () => {
  function duel(boxes: Box[] = []) {
    const events: { type: string; payload: any; toId?: number }[] = [];
    const m = new Match([{ id: 1, name: 'A', at: { x: 0, z: 0 } }, { id: 2, name: 'B', at: { x: 0, z: 10 } }], (type, payload, toId) => events.push({ type, payload, toId }), Math.random, world(...boxes));
    return { m, p: m.players.get(1)!, of: (type: string) => events.filter((e) => e.type === type) };
  }

  it('วิ่งอยู่ยิงไม่ได้ หยุดวิ่งครบเวลาแล้วยิงได้', () => {
    const g = duel();
    let seq = 0;
    const go = (buttons: number, n: number) => {
      for (let i = 0; i < n; i++) {
        g.m.queueInput(1, { seq: ++seq, buttons, yaw: Math.PI, pitch: 0 });
        g.m.step();
      }
    };
    go(Button.forward | Button.sprint, 10);
    g.m.queueFire(1, { seq, renderTick: g.m.tick, yaw: 0, pitch: 0 });
    go(Button.forward, 6);
    expect(g.of('shot')).toHaveLength(0);
    g.m.queueFire(1, { seq, renderTick: g.m.tick, yaw: 0, pitch: 0 });
    go(0, 1);
    expect(g.of('shot').length).toBeGreaterThan(0);
  });

  it('input มาเป็นชุดได้ และเดินทีละก้าวต่อ tick', () => {
    const g = duel();
    const input = (seq: number) => ({ seq, buttons: Button.forward, yaw: 0, pitch: 0 });
    g.m.queueInput(1, [input(1), input(2)]);
    g.m.step();
    expect(g.p.ack).toBe(1);
    g.m.step();
    expect(g.p.ack).toBe(2);
  });

  it('สลับปืนกลางรีโหลดไม่ทิ้งสถานะค้าง และต้องรอชักปืน', () => {
    const g = duel();
    Object.assign(g.p, { primary: 'rifle', weapon: 'rifle', reserve: 30, bloom: 1, aim: 1 });
    g.p.mag.rifle = 3;
    g.m.reload(1);
    g.m.switchWeapon(1, 'sidearm');
    expect(g.p).toMatchObject({ weapon: 'pistol', reloadUntilTick: 0, bloom: 0, aim: 0, reserve: 30, mag: { rifle: 3, pistol: 12 } });
    g.m.queueFire(1, { seq: 0, renderTick: 0, yaw: 0, pitch: 0 });
    g.m.step();
    expect(g.of('shot')).toHaveLength(0);
    for (let i = 0; i < 10; i++) g.m.step();
    g.m.queueFire(1, { seq: 0, renderTick: g.m.tick, yaw: 0, pitch: 0 });
    g.m.step();
    expect(g.p.mag.pistol).toBe(11);
  });

  it('ยิงทะลุผนังไม้แล้วแรงลดลง', () => {
    const g = duel([{ kind: 'shed', x: 0, z: 5, w: 6, d: 0.4, h: 3 }]);
    Object.assign(g.p, { primary: 'rifle', weapon: 'rifle', aim: 1 });
    g.p.mag.rifle = 1;
    g.m.queueFire(1, { seq: 0, renderTick: 0, yaw: 0, pitch: 0 });
    g.m.step();
    expect(g.m.players.get(2)!.hp).toBe(100 - 5);
    expect(g.of('shot')[0].payload.impacts.map((i: any) => i.surface)).toEqual(['wood', 'flesh']);
  });

  it('ที่เก็บเสียง: คนไกลไม่ได้ยิน และรอยตกใกล้ตัวไม่บอกที่มา', () => {
    const g = duel();
    g.p.mods = modBit('suppressor');
    g.m.players.get(2)!.move.z = 40;
    g.m.queueFire(1, { seq: 0, renderTick: 0, yaw: 0.2, pitch: 0.04 });
    g.m.step();
    const far = g.of('shot').filter((e) => e.toId === 2);
    expect(far.every((e) => e.payload.id === 0 && e.payload.from === null)).toBe(true);
  });
});
