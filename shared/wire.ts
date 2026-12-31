// กรอบข้อความบน WebSocket: ข้อความตัวอักษรคือ JSON [ชนิด, ข้อมูล] ข้อความไบต์คือ [รหัสชนิด, ...ข้อมูล]
export const binaryTypes = ['snapshot', 'voice'] as const;
export type BinaryType = (typeof binaryTypes)[number];

export function frame(type: BinaryType, bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(bytes.length + 1);
  out[0] = binaryTypes.indexOf(type);
  out.set(bytes, 1);
  return out;
}

export function unframe(data: ArrayBuffer): { type: BinaryType; bytes: Uint8Array } | undefined {
  const all = new Uint8Array(data);
  const type = binaryTypes[all[0]!];
  return type && { type, bytes: all.subarray(1) };
}

export const link = {
  pingSec: 3,
  silentSec: 10, // เงียบเกินนี้ถือว่าหลุด
  maxBytes: 1024,
  maxPerSec: 140, // input 30 + เสียง 25 + ยิง 10 เผื่อส่งเป็นก้อนหลังเน็ตสะดุด
  endedCode: 4000, // เซิร์ฟเวอร์ปิดเอง ไม่ต้องลองกลับเข้าห้อง
};
