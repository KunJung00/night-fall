import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [cloudflare()], // vite dev รันเซิร์ฟเวอร์เกมในเครื่องด้วย ที่พอร์ตเดียวกัน
  server: { port: 5173 },
  build: { assetsDir: 'build' }, // แยกไฟล์ที่มี hash ออกจาก public/assets เพื่อตั้งแคชคนละแบบ (public/_headers)
});
