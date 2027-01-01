// บอทบนแมปจริง: เดินถึงทุกที่ เล่นจนจบรอบ และติดกติกาเดียวกับผู้เล่น
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { movement, net, room as roomCfg, survival, truce } from '@game/shared/config.ts';
import { map, type GameMap } from '@game/shared/map.ts';
import type { SpeechMessage } from '@game/shared/messages.ts';
import { GameRoom } from '../server/src/rooms/GameRoom.ts';
import { Bots, withAllies, withBots } from '../server/src/systems/bots.ts';
import { Match } from '../server/src/systems/match.ts';
import { Nights } from '../server/src/systems/nights.ts';
import { Navigation } from '../server/src/systems/navigation.ts';
import { loadRecast, NavMesh } from '../server/src/systems/navmesh.ts';

beforeAll(() => loadRecast());
afterEach(() => vi.useRealTimers());

const field: GameMap = { size: 60, boxes: [], spawns: [{ x: 0, z: 0 }], rifleSpots: [], medSpots: [], scareSpots: [] };

/** ids = ตัวที่บอทคุม */
function play(entries: ConstructorParameters<typeof Match>[0], ids: number[], on: GameMap, seed = 1) {
  let s = seed * 7919;
  const rng = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const events: { type: string; payload: any; toId?: number }[] = [];
  let bots: Bots | undefined;
  const emit = (type: any, payload: any, toId?: number) => {
    events.push({ type, payload, toId });
    bots?.receive(type, payload, toId);
  };
  const m = new Match(entries, emit, rng, on);
  bots = new Bots(m, ids, emit, rng, on);
  return {
    m,
    bots,
    of: (type: string) => events.filter((e) => e.type === type),
    run(sec: number, each?: () => void) {
      for (let i = 0; i < sec * net.tickRate && m.phase !== 'ENDED'; i++) {
        bots!.step();
        m.step();
        each?.();
      }
    },
  };
}

describe('บอท', () => {
  it('navmesh ไปถึงทุกที่ที่เดินได้ รวมชั้นสอง และไม่ขึ้นหลังคา', () => {
    const nav = new NavMesh(map);
    const spots = new Navigation(map).openPoints();
    expect(spots.some((p) => p.y > 2.5)).toBe(true);
    for (const p of spots) {
      const end = nav.path({ x: 4, z: 0 }, p).at(-1)!;
      expect(Math.hypot(end.x - p.x, end.z - p.z)).toBeLessThan(0.8);
      expect(Math.abs(end.y - p.y)).toBeLessThan(0.4);
    }
    for (let i = 0; i < 300; i++) expect(nav.anywhere()!.y).toBeLessThan(3.5);
  });

  it.each([1, 2, 3])('เล่นกันเองจนเหลือผู้ชนะ ไม่เร็วเกินคน (เกมที่ %i)', (seed) => {
    const g = play(withBots([{ id: 1, name: 'A' }]), Array.from({ length: 10 }, (_, i) => i + 1), map, seed);
    const last = new Map([...g.m.players.values()].map((p) => [p.id, p.move]));
    let fastest = 0;
    g.run(25 * 60, () => {
      for (const p of g.m.players.values()) {
        fastest = Math.max(fastest, Math.hypot(p.move.x - last.get(p.id)!.x, p.move.z - last.get(p.id)!.z));
        last.set(p.id, p.move);
      }
    });
    expect(g.m.phase).toBe('ENDED');
    expect(fastest * net.tickRate).toBeLessThan(movement.sprintSpeed * 1.05);
    expect(g.of('speech').length).toBeGreaterThan(0);
  });

  it('มองเห็นเท่าที่คนเห็น: มืด ไฟฉาย กำแพง และข้างหลัง', () => {
    const sees = (z: number, light: boolean, boxes: GameMap['boxes'] = []) => {
      const g = play([{ id: 1, name: 'A', at: { x: 0, z } }, { id: 2, name: 'B', at: { x: 0, z: 0 } }], [2], { ...field, boxes });
      g.m.tick = 60 * net.tickRate; // พ้นช่วงตั้งหลัก
      const a = g.m.players.get(1)!;
      a.flashlight = light;
      const brain = (g.bots as any).bots.get(2);
      brain.yaw = 0;
      return brain.seesPlayer(a) as boolean;
    };
    expect(sees(20, false)).toBe(false);
    expect(sees(5, false)).toBe(true);
    expect(sees(20, true)).toBe(true);
    expect(sees(20, true, [{ kind: 'house', x: 0, z: 10, w: 6, d: 0.5, h: 3 }])).toBe(false);
    expect(sees(-5, true)).toBe(false);
  });

  it('เจอจัมป์สแกร์แล้วร้อง จนผู้ฟังออกมา', () => {
    const scary = { ...field, scareSpots: [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: -4, z: 0 }, { x: 0, z: 4 }, { x: 0, z: -4 }] };
    const yelled = Array.from({ length: 8 }, (_, seed) => {
      const g = play([{ id: 1, name: 'A', at: { x: 28, z: 28 } }, { id: 2, name: 'B', at: { x: 0, z: 1 } }], [2], scary, seed + 1);
      let out = false;
      g.run(20, () => void (out ||= g.m.listener.state !== 'HIDDEN'));
      return out;
    });
    expect(yelled).toContain(true);
  });

  it('พูดให้ได้ยินเฉพาะคนในระยะ', () => {
    const near = play([{ id: 1, name: 'A', at: { x: 0, z: 8 } }, { id: 2, name: 'B', at: { x: 0, z: 0 } }, { id: 3, name: 'C', at: { x: 29, z: 29 } }], [2], field);
    const [a, b, c] = [1, 2, 3].map((id) => near.m.players.get(id)!);
    near.run(120, () => {
      a.hp = c.hp = 100;
      a.move = { ...a.move, x: Math.max(-28, Math.min(28, b.move.x)), z: b.move.z > 0 ? b.move.z - 15 : b.move.z + 15 };
      c.move = { ...c.move, x: b.move.x > 0 ? -28 : 28, z: b.move.z > 0 ? -28 : 28 };
      near.bots.hearVoice(1, near.m.voiceAudience(1).ids);
    });
    const heard = near.of('speech');
    expect(heard.length).toBeGreaterThan(0);
    expect(heard.every((e) => e.toId === 1 && (e.payload as SpeechMessage).id === 2)).toBe(true);
  });

  it('ห้องบอทเริ่มทันทีและบอทขยับ', () => {
    const room = new GameRoom('ABCDEF', { bots: true });
    const sizes: number[] = [];
    const conn = { send: () => {}, sendBytes: (_: string, bytes: Uint8Array) => void sizes.push(bytes.length), close: () => {} };
    room.join(conn, 'Solo', 'a');
    room.message(conn, 'ready');
    const players = (room as any).match.players as Match['players'];
    const before = [...players.values()].map((p) => p.move);
    for (let i = 0; i < 300; i++) room.tick(1000 / net.tickRate + 0.01);
    const moved = [...players.values()].filter((p, i) => Math.hypot(p.move.x - before[i].x, p.move.z - before[i].z) > 2);
    expect(moved.length).toBeGreaterThanOrEqual(7);
    expect(players.get(1)!.move.x).toBe(before[0].x);
    expect(sizes.length).toBeGreaterThan(100);
  });
});

describe('ลูกเล่นของบอท', () => {
  const pair = (seed: number, third = { x: 29, z: 29 }) => play([{ id: 1, name: 'A', at: { x: 0, z: 6 } }, { id: 2, name: 'B', at: { x: 0, z: 0 } }, { id: 3, name: 'C', at: third }], [2], field, seed);
  const brain = (g: ReturnType<typeof play>) => (g.bots as any).bots.get(2);
  const timid = (g: ReturnType<typeof play>) => void (brain(g).nature.timid = true);

  it('ผู้ฟังเลียนเสียงบอทจากตำแหน่งของมันเอง', () => {
    const g = pair(1);
    (g.bots as any).speak(2, 'idle', false);
    const said = g.of('speech').length;
    Object.assign(g.m.listener, { state: 'INVESTIGATE', x: 10, y: 0, z: 10 });
    (g.bots as any).mimicAt = 0;
    (g.bots as any).mimic();
    const fake = g.of('speech').slice(said).map((e) => e.payload as SpeechMessage);
    expect(fake.length).toBeGreaterThan(0);
    expect(fake[0]).toMatchObject({ id: 2, line: 'idle', from: [10, 0, 10] });
  });

  it('กะพริบไฟฉายแล้วพักรบ ยิงใส่แล้วเลิก และไม่เชื่อซ้ำ', () => {
    let made = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const g = pair(seed);
      timid(g);
      for (let i = 0; i <= truce.blinks; i++) {
        (g.bots as any).watchLights();
        g.m.toggleFlashlight(1);
      }
      if (brain(g).leader !== 1) continue;
      made++;
      g.run(20);
      expect(g.of('hit').filter((e) => e.payload.shooter === 2 && e.payload.target === 1)).toHaveLength(0);
      if (!g.m.players.get(1)!.alive) continue;
      g.bots.receive('hit', { shooter: 1, target: 2 });
      expect(brain(g).leader).toBe(null);
      expect(brain(g).plead(g.m.players.get(1)!)).toBe(false);
    }
    expect(made).toBeGreaterThan(3);
  });

  it('หมดเวลาหรือเหลือสองคนสุดท้าย พันธมิตรแตกเสมอ รอบจึงจบได้', () => {
    const g = pair(1);
    timid(g);
    while (!brain(g).plead(g.m.players.get(1)!));
    g.m.forfeit(3);
    g.run(1);
    expect(brain(g).leader).toBe(null);
    expect(g.of('speech').some((e) => e.payload.line === 'betray')).toBe(true);
  });

  it('ห้องอัตโนมัติ: คนไม่ครบตามเวลาแล้วบอทเติม คนครบเองไม่มีบอท', () => {
    vi.useFakeTimers();
    const start = (people: number) => {
      const room = new GameRoom('ABCDEF', {});
      const conns = Array.from({ length: people }, () => ({ send: () => {}, sendBytes: () => {}, close: () => {} }));
      conns.forEach((c, i) => room.join(c, `P${i}0`, String(i)));
      const size = () => ((room as any).match?.players.size ?? 0) as number;
      const pass = (sec: number) => {
        vi.advanceTimersByTime(sec * 1000);
        room.tick(33);
      };
      return { room, size, pass };
    };
    const few = start(2);
    few.pass(roomCfg.botFillSec - 1);
    expect(few.size()).toBe(0);
    few.pass(1.1);
    expect(few.room.open).toBe(true); // ยังเข้ามาทันระหว่างนับ
    few.pass(roomCfg.countdownFullSec);
    expect(few.size()).toBe(roomCfg.botFillTo);
    const enough = start(4);
    enough.pass(roomCfg.countdownSec);
    expect(enough.size()).toBe(4);
  });

  it('ระดับความยาก: ค่าแปลกปลอมใช้ค่าปกติ', () => {
    const level = (difficulty: any) => (new GameRoom('ABCDEF', { bots: true, difficulty }) as any).level;
    expect([level('nightmare'), level('toString'), level(undefined)]).toEqual(['nightmare', 'normal', 'normal']);
  });
});

describe('เอาชีวิตรอด', () => {
  function team() {
    const events: { type: string; payload: any }[] = [];
    const emit = (type: any, payload: any) => void events.push({ type, payload });
    const m = new Match(withAllies({ id: 1, name: 'A' }), emit, Math.random, map, 1);
    const nights = new Nights(m, 1, map, emit);
    const run = (sec: number) => {
      for (let i = 0; i < sec * net.tickRate; i++) {
        for (const p of m.players.values()) if (p.alive) p.hp = 100;
        nights.step();
        m.step();
      }
    };
    return { m, run, of: (type: string) => events.filter((e) => e.type === type) };
  }

  it('ยิงไล่ครบทุกคืนแล้วชนะ มันอึดขึ้นทุกคืน และเพื่อนกลับมาตอนรุ่งสาง', () => {
    const g = team();
    g.run(survival.prepSec + 1);
    let hp = 0;
    for (let night = 1; night <= survival.nights; night++) {
      expect(g.m.listener.state).not.toBe('HIDDEN');
      expect(g.m.listener.power.hp).toBeGreaterThan(hp);
      hp = g.m.listener.power.hp;
      g.m.forfeit(2);
      g.m.listener.damage(hp, g.m.tick);
      g.run(1);
      if (night === survival.nights) break;
      expect(g.m.players.get(2)!.alive).toBe(true);
      expect(g.m.listener.state).toBe('HIDDEN');
      g.run(survival.dawnSec);
    }
    expect(g.of('result')[0].payload).toMatchObject({ winner: 1, nights: survival.nights });
  });

  it('ผู้เล่นตายคือจบ แม้เพื่อนยังอยู่ และยิงเพื่อนไม่เข้า', () => {
    const g = team();
    const [a, b] = [g.m.players.get(1)!, g.m.players.get(2)!];
    b.move = { ...a.move, z: a.move.z + 1.5 };
    g.run(0.2);
    g.m.queueFire(1, { seq: 0, renderTick: g.m.tick, yaw: 0, pitch: 0 });
    g.run(0.2);
    expect(g.of('hit')).toHaveLength(0);
    g.m.forfeit(1);
    expect(g.of('result')[0].payload).toMatchObject({ winner: null, nights: 0 });
  });
});
