// ตัวเลขสมดุลทั้งหมดอยู่ที่ไฟล์นี้ (SPEC ข้อ 3, 4.2)
// ★ = เจ้าของเกมยืนยันแล้ว ที่เหลือเป็นค่าเสนอ ปรับได้หลังทดสอบ

export const room = {
  maxPlayers: 10, // ★
  minPublic: 4, // ★
  minPrivate: 2,
  countdownSec: 20,
  countdownFullSec: 5,
  botFillSec: 30, // ห้องอัตโนมัติรอเท่านี้แล้วคนยังไม่ครบ: ให้บอทเติม
  botFillTo: 8, // จำนวนรวมคนกับบอท
  codeLength: 6,
  codeAlphabet: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
  nameMin: 2,
  nameMax: 16,
  roomNameMax: 24,
  reconnectSec: 15,
  resultSec: 30,
};

export const net = {
  tickRate: 30,
  snapshotRate: 20,
  inputRate: 30,
  interpolationMs: 100,
  maxRewindMs: 200,
  interestRadius: 60,
  inputBatch: 2, // รวม input ต่อข้อความ: โฮสต์คิดโควตาตามจำนวนข้อความขาเข้า
  wakingNoticeSec: 3,
};

export const movement = {
  crouchSpeed: 1.8,
  walkSpeed: 3.5,
  sprintSpeed: 5.5,
  sprintSec: 6,
  staminaRecoverSec: 8,
  exhaustedUntil: 0.25, // หมดแรงแล้วต้องฟื้นถึงสัดส่วนนี้จึงวิ่งได้อีก
  jumpHeight: 1.0,
  gravity: 18,
  radius: 0.35,
  height: 1.7,
  crouchHeight: 1.1,
  eyeHeight: 1.55,
  crouchEyeHeight: 0.95,
  stepHeight: 0.3, // ก้าวขึ้นได้เอง
  accel: 40, // ม./วินาที² ถึงความเร็วเดินใน ~0.09 วินาที
  friction: 32,
  airAccel: 8,
  aimSpeed: 0.6, // ตัวคูณความเร็วขณะเล็ง
};

export const combat = {
  maxHp: 100,
  range: 60,
  sprintOutSec: 0.15, // หยุดวิ่งแล้วต้องรอเท่านี้จึงยิงได้
  // ตัวเลขปืนอยู่ที่ weapons.ts พื้นผิวอยู่ที่ surfaces.ts
};

export const items = {
  rifleCount: 4,
  smgCount: 3,
  modCount: 2, // ต่อชนิดของแต่งปืน
  medCount: 6,
  medHeal: 40,
  medUseSec: 3,
  pickupRadius: 1.8,
};

export const flashlight = { range: 22, angleDeg: 40, fogEnd: 40, realLightsOthers: 3 };

export const jumpscare = {
  spots: 24,
  activePerRound: 8,
  radius: 1.5,
  showSec: 0.8,
  cooldownSec: 45,
};

export const noise = {
  micOverBaselineDb: 12,
  micHoldMs: 200,
  micSampleMs: 50,
  micMinIntervalSec: 3,
  calibrateSec: 3,
  minBaselineDb: -50, // ห้องเงียบมากหรือไม่ได้พูดตอนปรับระดับ
  maxThresholdDb: -8, // ไมค์ดังมากก็ยังต้องร้องถึงได้
  meterMax: 100,
  sprintPerSec: 6,
  decayPerSec: 10,
};

export const listener = {
  spawnMin: 25,
  spawnMax: 35,
  spawnClearance: 15,
  walkSpeed: 2.5,
  chaseSpeed: 5.0,
  senseRadius: 8,
  senseRadiusCrouched: 4,
  damage: 35,
  attackIntervalSec: 1.5,
  attackRange: 1.4,
  height: 2.4,
  walkSec: 4, // เดินแล้วหยุดเงี่ยหูฟังสลับกัน
  listenSec: 1.2,
  repelDamage: 150,
  investigateSec: 20,
  cooldownSec: 20,
  loseDistance: 20,
  loseSec: 4,
};

export const voice = { fullRadius: 5, silentRadius: 25, kbps: 24, frameMs: 40, maxFrameBytes: 600 };

export const match = {
  durationSec: 15 * 60, // ★
  quietBeforeRevealSec: 180,
  revealSec: 3,
  revealEverySec: 30,
  spawnMinDistance: 20,
};

/** บอท: ตัวเลขด้านการรับรู้ต้องไม่ดีกว่าสิ่งที่ผู้เล่นเห็นและได้ยินจริง */
export const bot = {
  thinkTicks: 5, // คิดทุกกี่ tick ส่วนการเดินและเล็งทำทุก tick
  fovDeg: 120,
  sightLit: 32, // เป้าเปิดไฟฉายหรือเพิ่งยิงจนเห็นแสงปากกระบอก
  settleSec: 40, // ต้นรอบยังไม่ไล่ล่าใคร
  sightSettling: 10,
  sightDark: 8, // เป้าอยู่ในความมืด
  sightDarkCrouched: 4,
  hearWalk: 12, // เท่ากับระยะเสียงเท้าในเครื่องผู้เล่น
  hearSprint: 22,
  beastSight: 16,
  lootRadius: 35,
  healBelow: 60,
  talkGapSec: 7, // ตัวเดียวกันพูดห่างกันอย่างน้อยเท่านี้
};

/** ตัวคูณฝีมือบอท และความอึดของผู้ฟังในโหมดเอาชีวิตรอด */
export const difficulty = {
  easy: { slow: 1.5, wobble: 1.6, bold: 0.6, settleSec: 60, beast: 0.75 },
  normal: { slow: 1, wobble: 1, bold: 1, settleSec: bot.settleSec, beast: 1 },
  nightmare: { slow: 0.6, wobble: 0.6, bold: 1.35, settleSec: 15, beast: 1.3 },
};
export type Difficulty = keyof typeof difficulty;

/** พักรบกับบอทขี้กลัว: พูดออกไมค์หรือกะพริบไฟฉายใกล้ ๆ */
export const truce = { radius: 12, chance: 0.6, minSec: 45, maxSec: 120, blinks: 3, blinkSec: 2.5 };

/** โหมดเอาชีวิตรอด: ผู้เล่นกับบอทเพื่อนสู้ผู้ฟัง */
export const survival = {
  allies: 3,
  nights: 10,
  prepSec: 20,
  dawnSec: 20,
  lureSec: 4,
  hpPerNight: 0.35,
  chaseSpeed: 4.4,
  speedPerNight: 0.1,
  maxChaseSpeed: 5.3, // ต้องช้ากว่าวิ่งเสมอ
  damage: 25,
  damagePerNight: 3,
  dawnHeal: 30,
  reviveHp: 60,
  medsPerNight: 2,
};
