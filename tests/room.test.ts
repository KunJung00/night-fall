// ห้องจริงผ่าน WebSocket: การเข้าห้อง ข้อมูลล็อบบี้ และการปฏิเสธที่ต้องไม่ทำให้เซิร์ฟเวอร์ล่ม
import { Client, type Room } from '@colyseus/sdk';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LobbyMessage } from '@game/shared/messages.ts';
import { createServer } from '../server/src/app.ts';
import { cleanLimit, cleanRoomName } from '../server/src/rooms/MatchRoom.ts';

const PORT = 2691;
const server = createServer();
const client = new Client(`ws://localhost:${PORT}`);
const crashes: unknown[] = [];
const onCrash = (e: unknown) => crashes.push(e);

beforeAll(async () => {
  process.on('unhandledRejection', onCrash);
  await server.listen(PORT);
});
afterAll(async () => {
  process.off('unhandledRejection', onCrash);
  await server.gracefullyShutdown(false);
});

function watch(room: Room) {
  const seen: { lobby?: LobbyMessage } = {};
  room.onMessage('*', (type, payload) => {
    if (type === 'lobby') seen.lobby = payload as LobbyMessage;
  });
  room.send('ready');
  return seen;
}

describe('ห้อง', () => {
  it('ทำความสะอาดชื่อห้องและจำนวนคน', () => {
    expect(cleanRoomName('  บ้าน\u0000ผี  ')).toBe('บ้านผี');
    expect(cleanRoomName('x'.repeat(99))).toHaveLength(24);
    expect(cleanRoomName({})).toBe('');
    expect([1, 5, 99, 2.5, '4', undefined].map(cleanLimit)).toEqual([2, 5, 10, 10, 10, 10]);
  });

  it('ชื่อห้อง จำนวนคน และสถานะพร้อมไปถึงทุกคน แล้วคนมาช้าถูกปฏิเสธโดยเซิร์ฟเวอร์ไม่ล่ม', async () => {
    const a = await client.create('match', { name: 'Host', private: true, roomName: 'บ้านผี', maxPlayers: 3 });
    const seenA = watch(a);
    const b = await client.joinById(a.roomId, { name: 'Guest' });
    const seenB = watch(b);
    b.send('setReady', true);
    await vi.waitFor(() => expect(seenA.lobby?.players).toMatchObject([{ name: 'Host', ready: true }, { name: 'Guest', ready: true }]));
    expect(seenB.lobby).toMatchObject({ roomName: 'บ้านผี', maxPlayers: 3, hostId: seenA.lobby!.yourId });
    b.send('startMatch'); // ไม่ใช่หัวหน้าห้อง
    await new Promise((r) => setTimeout(r, 100));
    expect(seenA.lobby?.phase).toBe('WAITING');

    await expect(client.joinById(a.roomId, { name: 'x' })).rejects.toThrow('invalid_name');
    a.send('startMatch');
    await vi.waitFor(() => expect(seenB.lobby?.phase).toBe('PLAYING'));
    await expect(client.joinById(a.roomId, { name: 'Late' })).rejects.toThrow('already_started');
    await new Promise((r) => setTimeout(r, 100));
    expect(crashes).toEqual([]);
    await Promise.all([a.leave(), b.leave()]);
  });

  it('ห้องเต็มและห้องที่ไม่มีอยู่ตอบต่างกัน', async () => {
    const a = await client.create('match', { name: 'Host', private: true, maxPlayers: 2 });
    const b = await client.joinById(a.roomId, { name: 'Guest' });
    await expect(client.joinById(a.roomId, { name: 'Third' })).rejects.toThrow('is locked');
    await expect(client.joinById('ZZZZZZ', { name: 'Third' })).rejects.toThrow('not found');
    await Promise.all([a.leave(), b.leave()]);
  });
});
