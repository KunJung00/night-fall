import { defineConfig } from 'vite';

// บน Cloudflare Pages ต้องรู้ที่อยู่เซิร์ฟเวอร์เกม ไม่อย่างนั้นหน้าเว็บขึ้นได้แต่เข้าห้องไม่ได้
if (process.env.CF_PAGES && !/^wss:\/\/[^/]+$/.test(process.env.VITE_SERVER_URL ?? '')) {
  throw new Error('Set VITE_SERVER_URL to the game server, e.g. wss://night-fall-server.onrender.com (see DEPLOY.md)');
}

export default defineConfig({
  server: { port: 5173 },
  build: { assetsDir: 'build' }, // แยกไฟล์ที่มี hash ออกจาก public/assets เพื่อตั้งแคชคนละแบบ (public/_headers)
});
