import { Client, type Room } from '@colyseus/sdk';
import { net } from '@game/shared/config.ts';
import type { JoinOptions, ServerMessages } from '@game/shared/messages.ts';

const url = import.meta.env.VITE_SERVER_URL || `ws://${location.hostname}:${net.port}`;
const client = new Client(url);

export type Join = { kind: 'quick' } | { kind: 'create'; roomName?: string; maxPlayers?: number } | { kind: 'bots' } | { kind: 'code'; code: string };

export function connect(join: Join, name: string): Promise<Room> {
  const options: JoinOptions = { name };
  if (join.kind === 'quick') return client.joinOrCreate('match', options);
  if (join.kind === 'create') return client.create('match', { ...options, private: true, roomName: join.roomName, maxPlayers: join.maxPlayers });
  if (join.kind === 'bots') return client.create('match', { ...options, bots: true });
  return client.joinById(join.code, options);
}

export function on<K extends keyof ServerMessages>(room: Room, type: K, handler: (payload: ServerMessages[K]) => void) {
  room.onMessage<ServerMessages[K]>(type as never, handler);
}
