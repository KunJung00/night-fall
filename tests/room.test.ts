// ห้อง: การเข้าห้อง ข้อมูลล็อบบี้ การปฏิเสธ และการกลับเข้าหลังหลุด
import { afterEach, describe, expect, it, vi } from 'vitest';
import { room as cfg } from '@game/shared/config.ts';
import type { LobbyMessage } from '@game/shared/messages.ts';
import { cleanLimit, cleanRoomName, GameRoom, type Conn } from '../server/src/rooms/GameRoom.ts';

function player() {
  const seen: { lobby?: LobbyMessage; closed?: boolean } = {};
  const conn: Conn = {
    send: (type, payload) => void (type === 'lobby' && (seen.lobby = payload as LobbyMessage)),
    sendBytes: () => {},
    close: () => void (seen.closed = true),
  };
  return { conn, seen };
}

afterEach(() => vi.useRealTimers());

describe('ห้อง', () => {
  it('ทำความสะอาดชื่อห้องและจำนวนคน', () => {
    expect(cleanRoomName('  บ้าน\u0000ผี  ')).toBe('บ้านผี');
    expect(cleanRoomName('x'.repeat(99))).toHaveLength(24);
    expect(cleanRoomName({})).toBe('');
    expect([1, 5, 99, 2.5, '4', undefined].map(cleanLimit)).toEqual([2, 5, 10, 10, 10, 10]);
  });

  it('ชื่อห้อง จำนวนคน และสถานะพร้อมไปถึงทุกคน หัวหน้าเท่านั้นที่เริ่มได้', () => {
    const room = new GameRoom('ABCDEF', { private: true, roomName: 'บ้านผี', maxPlayers: 3 });
    const a = player();
    const b = player();
    expect(room.join(a.conn, 'Host', 'a')).toBeUndefined();
    expect(room.join(b.conn, 'Guest', 'b')).toBeUndefined();
    room.message(b.conn, 'setReady', true);
    expect(a.seen.lobby?.players).toMatchObject([{ name: 'Host', ready: true }, { name: 'Guest', ready: true }]);
    expect(b.seen.lobby).toMatchObject({ code: 'ABCDEF', roomName: 'บ้านผี', maxPlayers: 3, hostId: a.seen.lobby!.yourId });
    room.message(b.conn, 'startMatch');
    expect(a.seen.lobby?.phase).toBe('WAITING');
    expect(room.join(player().conn, 'x', 'x')).toBe('invalid_name');
    room.message(a.conn, 'startMatch');
    expect(b.seen.lobby?.phase).toBe('PLAYING');
    expect(room.join(player().conn, 'Late', 'c')).toBe('already_started');
  });

  it('ห้องเต็มไม่รับเพิ่ม และห้องบอทรับคนเดียว', () => {
    const room = new GameRoom('ABCDEF', { private: true, maxPlayers: 2 });
    room.join(player().conn, 'Host', 'a');
    room.join(player().conn, 'Guest', 'b');
    expect(room.join(player().conn, 'Third', 'c')).toBe('is locked');
    const bots = new GameRoom('ABCDEF', { bots: true });
    bots.join(player().conn, 'Solo', 'a');
    expect(bots.join(player().conn, 'Other', 'b')).toBe('is locked');
  });

  it('หลุดแล้วกลับได้ภายในเวลา เกินแล้วที่นั่งหาย', () => {
    vi.useFakeTimers();
    const room = new GameRoom('ABCDEF', {});
    const a = player();
    room.join(a.conn, 'Host', 'a');
    room.drop(a.conn);
    vi.advanceTimersByTime((cfg.reconnectSec - 1) * 1000);
    expect(room.tick(33)).toBe(false);
    const back = player();
    expect(room.reconnect(back.conn, 'a')).toBe(true);
    expect(room.reconnect(player().conn, 'nope')).toBe(false);
    room.drop(back.conn);
    vi.advanceTimersByTime(cfg.reconnectSec * 1000);
    expect(room.tick(33)).toBe(true);
    expect(room.reconnect(player().conn, 'a')).toBe(false);
  });

  it('ห้องอัตโนมัติปิดรับเมื่อเต็ม และนับถอยหลังเมื่อครบขั้นต่ำ', () => {
    const room = new GameRoom('ABCDEF', {});
    const all = Array.from({ length: cfg.maxPlayers }, (_, i) => {
      const p = player();
      expect(room.open).toBe(true);
      expect(room.join(p.conn, `P${i}0`, String(i))).toBeUndefined();
      return p;
    });
    expect(room.open).toBe(false);
    expect(all[0]!.seen.lobby?.phase).toBe('COUNTDOWN');
  });
});
