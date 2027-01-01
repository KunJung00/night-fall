import { describe, expect, it } from 'vitest';
import { combat, items, jumpscare, listener as beast, match as rules, net, noise } from '@game/shared/config.ts';
import type { GameMap } from '@game/shared/map.ts';
import { bottomOf, map as realMap, topOf } from '@game/shared/map.ts';
import { Button } from '@game/shared/movement.ts';
import { decodeSnapshot, encodeSnapshot } from '@game/shared/snapshot.ts';
import { Match } from '../server/src/systems/match.ts';
import { withBots } from '../server/src/systems/bots.ts';
import { Navigation } from '../server/src/systems/navigation.ts';

const empty: GameMap = { size: 120, boxes: [], spawns: [{ x: 0, z: 0 }, { x: 0, z: 10 }], rifleSpots: [], medSpots: [], scareSpots: [] };

function setup(map: Partial<GameMap> = {}, at = [{ x: 0, z: 0 }, { x: 0, z: 10 }]) {
  const events: { type: string; payload: any; toId?: number }[] = [];
  const m = new Match(at.map((p, i) => ({ id: i + 1, name: `P${i + 1}`, at: p })), (type, payload, toId) => events.push({ type, payload, toId }), Math.random, { ...empty, ...map });
  let seq = 0;
  const of = (type: string) => events.filter((e) => e.type === type);
  return {
    m,
    of,
    p: (id: number) => m.players.get(id)!,
    run(sec: number, each?: () => void) {
      for (let i = 0; i < Math.round(sec * net.tickRate); i++) {
        each?.();
        m.step();
      }
    },
    input: (id: number, buttons: number, yaw = 0) => m.queueInput(id, { seq: ++seq, buttons, yaw, pitch: 0 }),
    fire: (id: number, yaw = 0) => m.queueFire(id, { seq: 0, renderTick: m.tick, yaw, pitch: 0 }),
  };
}

describe('อาวุธและของ', () => {
  it.each([['pistol', 7], ['rifle', 9], ['smg', 10]] as const)('%s ฆ่าใน %i นัด', (weapon, shots) => {
    const g = setup();
    Object.assign(g.p(1), { primary: weapon === 'pistol' ? null : weapon, weapon, reserve: 60 });
    Object.assign(g.p(1).mag, { rifle: 30, smg: 25 });
    g.run(5, () => g.fire(1));
    expect(g.of('hit')).toHaveLength(shots);
    expect(g.of('death')[0].payload).toEqual({ target: 2, killer: 1, cause: 'player' });
    expect(g.of('result')[0].payload.winner).toBe(1);
  });

  it('เก็บไรเฟิล รีโหลดหักกระสุนสำรอง และตกเมื่อตาย', () => {
    const g = setup({ rifleSpots: [{ x: 1, z: 0 }] });
    g.m.pickup(2);
    expect(g.p(2).primary).toBe(null); // ไกลเกิน
    g.m.pickup(1);
    expect(g.p(1)).toMatchObject({ primary: 'rifle', weapon: 'rifle', reserve: 60 });
    expect(g.m.itemList()).toHaveLength(0);
    g.p(1).mag.rifle = 5;
    g.m.reload(1);
    g.run(3);
    expect(g.p(1)).toMatchObject({ mag: { rifle: 30 }, reserve: 35 });
    g.m.forfeit(1);
    expect(g.m.itemList()).toMatchObject([{ kind: 'rifle' }]);
  });

  it('ยาฟื้นเลือดหลังครบเวลา และใช้ตอนเลือดเต็มไม่ได้', () => {
    const g = setup({ medSpots: [{ x: 0, z: 1 }] });
    g.m.pickup(1);
    g.m.heal(1);
    expect(g.p(1).healUntilTick).toBe(0);
    g.p(1).hp = 30;
    g.m.heal(1);
    g.run(items.medUseSec - 0.1);
    expect(g.p(1).hp).toBe(30);
    g.run(0.2);
    expect(g.p(1)).toMatchObject({ hp: 30 + items.medHeal, hasMed: false });
  });
});

describe('จัมป์สแกร์', () => {
  it('ส่งให้คนที่โดนคนเดียว ครั้งเดียวต่อจุด และไม่ลดเลือด', () => {
    const g = setup({ scareSpots: [{ x: 0, z: 2 }] });
    g.run(2, () => g.input(1, Button.forward));
    g.run(jumpscare.cooldownSec + 1);
    g.run(2, () => g.input(1, Button.back));
    expect(g.of('jumpscare')).toHaveLength(1);
    expect(g.of('jumpscare')[0].toId).toBe(1);
    expect(g.p(1).hp).toBe(combat.maxHp);
  });

  it('สุ่มจุดใหม่ทุกรอบ', () => {
    const sets = Array.from({ length: 5 }, () => JSON.stringify(setup({ scareSpots: realMap.scareSpots }).m.scareSpots));
    expect(new Set(sets).size).toBeGreaterThan(1);
    expect(JSON.parse(sets[0])).toHaveLength(jumpscare.activePerRound);
  });
});

describe('เสียงและผู้ฟัง', () => {
  const far = [{ x: 0, z: 0 }, { x: 50, z: 50 }];

  it('ไม่มีไมค์: วิ่งและยิงสะสมจนเรียกได้ แต่เดินไม่เรียก', () => {
    const g = setup({}, far);
    g.run(5, () => g.input(1, Button.forward));
    expect(g.p(1).noise).toBe(0);
    g.run(4, () => g.fire(1, Math.PI));
    expect(g.m.listener.state).not.toBe('HIDDEN');
  });

  it('มีไมค์: ยิงไม่เรียก แต่ร้องดังเรียก และส่ง loud ปลอมตอนปิดไมค์ไม่ได้', () => {
    const g = setup({}, far);
    g.m.loud(1);
    expect(g.m.listener.state).toBe('HIDDEN');
    g.m.setMic(1, true);
    g.run(4, () => g.fire(1, Math.PI));
    expect(g.m.listener.state).toBe('HIDDEN');
    g.m.loud(1);
    expect(g.m.listener.state).toBe('INVESTIGATE');
    const d = Math.hypot(g.m.listener.x, g.m.listener.z);
    expect(d).toBeGreaterThanOrEqual(beast.spawnMin);
    expect(d).toBeLessThanOrEqual(beast.spawnMax);
  });

  it('เดินมาหาต้นเสียง ไล่ และฆ่าคนที่ยืนนิ่ง', () => {
    const g = setup({}, far);
    g.m.setMic(1, true);
    g.m.loud(1);
    g.run(20);
    expect(g.of('death')[0]?.payload).toEqual({ target: 1, killer: null, cause: 'listener' });
  });

  it('ยิงครบแล้วหาย และช่วงพักไม่ตอบสนองเสียง', () => {
    const g = setup({}, far);
    g.m.setMic(1, true);
    g.m.loud(1);
    for (let i = 0; i < 9; i++) g.m.listener.damage(15, g.m.tick);
    expect(g.m.listener.state).toBe('INVESTIGATE');
    g.m.listener.damage(15, g.m.tick);
    expect(g.m.listener.state).toBe('HIDDEN');
    g.run(noise.micMinIntervalSec + 1);
    g.m.loud(1);
    expect(g.m.listener.state).toBe('HIDDEN');
    g.run(beast.cooldownSec);
    g.m.loud(1);
    expect(g.m.listener.state).toBe('INVESTIGATE');
  });

  it('กระสุนจริงโดนผู้ฟัง', () => {
    const g = setup({}, far);
    g.m.setMic(1, true);
    g.m.loud(1);
    g.run(0.3, () => g.input(1, Button.aim)); // เล็งก่อน เพราะยิงจากสะโพกที่ 30 ม. กระจายกว้างกว่าตัวมัน
    g.fire(1, Math.atan2(g.m.listener.x, g.m.listener.z));
    g.run(0.1);
    expect(g.of('hit')[0]?.payload).toEqual({ shooter: 1, target: 0 });
  });

  it('แมปจริง: ทุกจุดเกิดเดินถึงกันโดยไม่ทะลุกำแพง', () => {
    const nav = new Navigation(realMap);
    for (const s of realMap.spawns) {
      const path = nav.path(s, { x: 4, z: 0 });
      expect(Math.hypot(path.at(-1)!.x - 4, path.at(-1)!.z)).toBeLessThan(1);
      for (const p of path) expect(realMap.boxes.some((b) => Math.abs(p.x - b.x) < b.w / 2 && Math.abs(p.z - b.z) < b.d / 2 && topOf(b) > p.y + 0.1 && bottomOf(b) < p.y + 1.7)).toBe(false);
    }
  });
});

describe('แชทเสียง', () => {
  it('ได้ยินตามระยะ และคนตายแยกช่อง', () => {
    const g = setup({}, [{ x: 0, z: 0 }, { x: 0, z: 10 }, { x: 0, z: 40 }, { x: 5, z: 0 }]);
    expect(g.m.voiceAudience(1)).toEqual({ ids: [2, 4], dead: false });
    g.m.forfeit(2);
    g.m.forfeit(3);
    expect(g.m.voiceAudience(1).ids).toEqual([4]);
    expect(g.m.voiceAudience(2)).toEqual({ ids: [3], dead: true });
  });
});

describe('รอบและข้อมูล', () => {
  it('เงียบเกินกำหนดแล้วเปิดเผยตำแหน่ง ครบเวลาแล้วต่อเวลา', () => {
    const g = setup();
    g.run(rules.quietBeforeRevealSec + 1);
    expect(g.of('reveal')).toHaveLength(1);
    g.run(rules.durationSec - rules.quietBeforeRevealSec);
    expect(g.m.phase).toBe('OVERTIME');
  });

  it('snapshot เข้ารหัสแล้วถอดกลับได้ และไม่เกินงบ 250 ไบต์', () => {
    const g = setup({}, Array.from({ length: 10 }, (_, i) => ({ x: i * 3, z: 0 })));
    g.m.setMic(1, true);
    g.m.loud(1);
    Object.assign(g.p(1), { primary: 'rifle', weapon: 'rifle', reserve: 42, hasMed: true, mods: 5 });
    g.run(0.5);
    const s = g.m.snapshotFor(1)!;
    const bytes = encodeSnapshot(s);
    expect(bytes.length).toBeLessThanOrEqual(250);
    const d = decodeSnapshot(bytes);
    expect(d.others).toHaveLength(9);
    expect(d.self).toMatchObject({ primary: 'rifle', weapon: 'rifle', hasMed: true, reserve: 42, mods: 5 });
    expect(d.listener!.x).toBeCloseTo(s.listener!.x, 1);
    expect(d.listener!.chasing).toBe(s.listener!.chasing);
  });
});

it('โหมดบอท: ไม่มีใครเกิดซ้อนกัน', () => {
  for (let seed = 1; seed <= 30; seed++) {
    let s = seed;
    const rng = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const m = new Match(withBots([{ id: 1, name: 'A' }], 10, rng), () => {}, rng, realMap);
    const at = [...m.players.values()].map((p) => p.move);
    for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1);
  }
});
