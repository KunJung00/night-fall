import type { ListenerSnapshot, OtherSnapshot, Snapshot } from '@game/shared/snapshot.ts';

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const mixAngle = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

/** ตำแหน่งสิ่งอื่น ณ tick ที่ต้องการ จาก snapshot สองอันที่คร่อมอยู่ */
export function sample(buffer: Snapshot[], tick: number): { others: OtherSnapshot[]; listener: ListenerSnapshot | null } {
  const next = buffer.find((s) => s.tick >= tick) ?? buffer.at(-1);
  if (!next) return { others: [], listener: null };
  const prev = [...buffer].reverse().find((s) => s.tick < next.tick && s.tick <= tick) ?? next;
  const k = next.tick === prev.tick ? 1 : Math.max(0, Math.min(1, (tick - prev.tick) / (next.tick - prev.tick)));
  const others = next.others.map((b) => {
    const a = prev.others.find((o) => o.id === b.id) ?? b;
    return { ...b, x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), z: mix(a.z, b.z, k), yaw: mixAngle(a.yaw, b.yaw, k), pitch: mix(a.pitch, b.pitch, k) };
  });
  const b = next.listener;
  const a = prev.listener ?? b;
  return { others, listener: a && b && { ...b, x: mix(a.x, b.x, k), z: mix(a.z, b.z, k), yaw: mixAngle(a.yaw, b.yaw, k) } };
}
