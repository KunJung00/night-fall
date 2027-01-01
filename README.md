# NIGHTFALL DEATHMATCH

ดู `FEATURES.md` (มีอะไรบ้าง) `SPEC.md` (ทำอย่างไร) และ `DEPLOY.md` (ขึ้นโฮสต์)

## รัน

```sh
npm install
npm run dev        # หน้าเว็บและเซิร์ฟเวอร์เกมที่ http://localhost:5173
npm run typecheck
npm run build
npm test
npm run loadtest -- http://localhost:5173 25   # ผู้เล่นจำลอง 10 คน (ต้องเปิดเซิร์ฟเวอร์ไว้)
```

ทดสอบคนเดียว: กด "เล่น" แล้วเลือก "เล่นกับบอท" ในหน้าเลือกโหมด เลือกตัวใครตัวมันหรือเอาชีวิตรอด และความยาก (`SPEC.md` ข้อ 3.11–3.12)

## โครงสร้าง

- `shared/` ตัวเลขสมดุล (`config.ts` กติกา, `weapons.ts` ปืน, `surfaces.ts` วัสดุ) การเคลื่อนที่ การยิง ข้อความ snapshot และแมป
- `server/src/` `systems/match.ts` คือกติกา, `systems/bots.ts` คือบอท, `systems/navmesh.ts` คือเส้นทางเดินของบอท (Recast), `systems/nights.ts` คือโหมดเอาชีวิตรอด, `rooms/GameRoom.ts` คือห้อง, `worker.ts` ต่อกับ Durable Objects
- `client/src/` เมนู ล็อบบี้ ฉาก 3D การควบคุม HUD และภาษา
- `tests/` เทสต์กติกา การเคลื่อนที่ กระสุน และความรู้สึกปืน
- `scripts/loadtest.ts` วัดห้อง 10 คน

## สถานะ

ระบบหลักของ v1 มีครบแล้ว: ห้อง เดิน ปืนพก ไรเฟิล ปืนกลมือ ของแต่งปืน ยา บ้านสองชั้น ไฟฉาย จัมป์สแกร์ ผู้ฟัง ไมค์ แชทเสียง จอสัมผัส
โมเดล ภาพ และเสียงสร้างด้วยโค้ดทั้งหมด (ดู `ASSETS.md`)

ยังไม่ได้ทำ: เงาแบบเรียลไทม์ และรายการทดสอบใน `SPEC.md` ข้อ 9
