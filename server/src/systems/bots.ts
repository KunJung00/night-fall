// บอทยืนนิ่งสำหรับทดสอบคนเดียว: ไม่ส่ง input ไม่ยิง
import { lookDirection, rayWorld } from '@game/shared/combat.ts';
import { movement, room } from '@game/shared/config.ts';
import type { GameMap, Point } from '@game/shared/map.ts';

// ตำแหน่งบอทใกล้ เทียบกับผู้เล่น (+z คือทิศที่กล้องหันตอนเริ่ม)
const NEAR = [{ x: 0, z: 6 }, { x: -3, z: 10 }, { x: 3, z: 14 }];

function visible(from: Point, offset: Point, map: GameMap): boolean {
  const eye = { x: from.x, y: movement.eyeHeight, z: from.z };
  const direction = lookDirection(Math.atan2(offset.x, offset.z), 0);
  return rayWorld(eye, direction, map) > Math.hypot(offset.x, offset.z) + movement.radius;
}

/** ผู้เล่นกับบอทจนเต็มห้อง โดย 3 ตัวแรกยืนในสายตาผู้เล่น ที่เหลือกระจายตามจุดเกิด */
export function withBots(player: { id: number; name: string }, map: GameMap) {
  const start = map.spawns.find((s) => NEAR.every((o) => visible(s, o, map)));
  const bots = Array.from({ length: room.maxPlayers - 1 }, (_, i) => ({
    id: player.id + 1 + i,
    name: `Bot ${i + 1}`,
    at: start && NEAR[i] && { x: start.x + NEAR[i].x, z: start.z + NEAR[i].z },
  }));
  return [{ ...player, at: start }, ...bots];
}
