// Worker ตัวเดียว: หน้าเว็บที่ Vite build และเซิร์ฟเวอร์เกม (วิธีขึ้น: DEPLOY.md)
import { defineConfig, exports } from 'cf/config';
import * as entrypoint from '../server/src/worker.ts' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'night-fall',
    compatibilityDate: '2026-12-01',
    entrypoint,
    assets: { notFoundHandling: '404-page', runWorkerFirst: ['/ws'] },
    exports: {
      Directory: exports.durableObject({ storage: 'sqlite' }),
      RoomObject: exports.durableObject({ storage: 'sqlite' }),
    },
  },
});
