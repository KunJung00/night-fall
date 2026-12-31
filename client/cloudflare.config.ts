// Worker ตัวเดียว: หน้าเว็บที่ Vite build และเซิร์ฟเวอร์เกม (วิธีขึ้น: DEPLOY.md)
import { bindings, defineConfig, exports } from 'cf/config';
import * as entrypoint from '../server/src/worker.ts' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'night-fall',
    compatibilityDate: '2026-12-01',
    entrypoint,
    assets: { notFoundHandling: '404-page', runWorkerFirst: ['/ws', '/online'] },
    // เข้าห้องได้ไม่เกิน 60 ครั้งต่อนาทีต่อหนึ่ง IP กันสร้างห้องรัวจนโควตาหมด
    env: { JOIN_LIMIT: bindings.rateLimit({ namespace: '734301', simple: { limit: 60, period: 60 } }) },
    exports: {
      Directory: exports.durableObject({ storage: 'sqlite' }),
      Presence: exports.durableObject({ storage: 'sqlite' }),
      RoomObject: exports.durableObject({ storage: 'sqlite' }),
    },
  },
});
