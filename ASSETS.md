# ที่มาของภาพและเสียง

เสียงและโมเดลส่วนใหญ่สร้างด้วยโค้ดในโปรเจกต์นี้ ส่วนพื้นผิว โมเดลบางชิ้น ภาพเมนู และฟอนต์มาจากไฟล์ด้านล่าง

| สิ่งของ | ไฟล์ |
|---|---|
| ตัวละคร ผู้ฟัง แขน ไรเฟิล ปืนกลมือ ของแต่ง | `client/src/scenes/models.ts` |
| ท้องฟ้า บ้าน ต้นไม้ ก้อนหิน การวางหญ้า | `client/src/scenes/scenery.ts` |
| เส้นกระสุน รอยกระสุน สะเก็ด ปลอก | `client/src/scenes/effects.ts` |
| ภาพผี 3 แบบ | `client/src/horror/jumpscare.ts` |
| เสียงทั้งหมด รวมเสียงเมนู | `client/src/audio/engine.ts` |
| เสียงพูดของบอท | เสียงอ่านในเครื่องผู้เล่น (`client/src/audio/speech.ts`) ไม่มีไฟล์แจกจ่าย |
| ไอคอน UI | `client/src/ui/icons.ts` |

## พื้นผิวและโมเดลจาก Poly Haven (CC0 1.0)

ใช้เชิงพาณิชย์ได้ ไม่ต้องให้เครดิต ดาวน์โหลดเมื่อ 31 ธ.ค. 2026 จาก `https://polyhaven.com/a/<ชื่อ>` ย่อเป็น WebP คูณเงาซอก (AO) ลงสีแล้ว เก็บใน `client/src/art/` ไฟล์ `_n` คือลายนูน `_s` คือความวาว

| ไฟล์ | ชื่อต้นทาง |
|---|---|
| ground | brown_mud_leaves_01 |
| plaster / inner | worn_mossy_plasterwall / damaged_plaster |
| shed / floor / planks | weathered_planks / wood_planks_dirt / old_planks_02 |
| roof / stone / rock | grey_roof_01 / rustic_stone_wall / mossy_rock |
| bark / bough / grass / fern | pine_bark / fir_tree_01 / grass_medium_01 / fern_02 |
| cloth / leather, skin | denim_fabric_04 / fabric_leather_01 |
| pistol / car / med / crate และ `models.bin` | service_pistol / covered_car / medical_box / wooden_crate_01 (ลดเหลี่ยมแล้ว) และ fern_02 |

## ไฟล์ภาพและฟอนต์

| สิ่งของ | ไฟล์ | ที่มา |
|---|---|---|
| ภาพพื้นหลัง 4 ภาพ | `client/public/assets/bg/` | เจ้าของเกมจัดเตรียม แปลงเป็น WebP |
| โลโก้ | `client/public/assets/logo.webp` | ตัดจากภาพชื่อเกมของเจ้าของเกม |
| ไอคอนแท็บ | `client/public/favicon-*.png`, `apple-touch-icon.png` | เจ้าของเกมจัดเตรียม ครอปและย่อ |
| ฟอนต์ Kanit และ Barlow Condensed | แพ็กเกจ `@fontsource/*` | SIL Open Font License 1.1 |

ถ้าเพิ่มไฟล์จากภายนอก ให้บันทึกที่มาและสัญญาอนุญาตที่นี่
