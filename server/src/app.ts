import { defineRoom, defineServer } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { MatchRoom } from './rooms/MatchRoom.ts';

export const createServer = () =>
  defineServer({
    rooms: { match: defineRoom(MatchRoom) },
    transport: new WebSocketTransport({ maxPayload: 1024 }),
  });
