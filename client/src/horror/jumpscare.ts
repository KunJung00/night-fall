// ภาพผีเต็มจอ 3 แบบ วาดด้วยโค้ด ภาพนิ่งเด้งครั้งเดียว ไม่กะพริบ (SPEC 3.5)
import { jumpscare } from '@game/shared/config.ts';
import { t } from '../i18n/index.ts';

const W = 640;
const H = 800;
type Ctx = CanvasRenderingContext2D;

function blob(c: Ctx, x: number, y: number, rx: number, ry: number, stops: [number, string][], tilt = 0) {
  c.save();
  c.translate(x, y);
  c.rotate(tilt);
  c.scale(rx, ry);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  stops.forEach(([at, color]) => g.addColorStop(at, color));
  c.fillStyle = g;
  c.beginPath();
  c.arc(0, 0, 1, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

const HOLE: [number, string][] = [[0, '#000'], [0.62, '#050202'], [0.85, 'rgba(30,8,6,.75)'], [1, 'rgba(40,14,10,0)']];
const skin = (light: string, dark: string): [number, string][] => [[0, light], [0.6, dark], [0.92, 'rgba(18,14,14,.95)'], [1, 'rgba(0,0,0,0)']];

function strands(c: Ctx, count: number, spread: number, length: number) {
  for (let i = 0; i < count; i++) {
    const x = W / 2 + (Math.random() - 0.5) * spread;
    c.strokeStyle = `rgba(${6 + Math.random() * 14},5,8,${0.6 + Math.random() * 0.4})`;
    c.lineWidth = 1 + Math.random() * 5;
    c.beginPath();
    c.moveTo(W / 2 + (x - W / 2) * 0.35, 40 + Math.random() * 60);
    c.bezierCurveTo(x, 160, x + (Math.random() - 0.5) * 90, 420, x + (Math.random() - 0.5) * 60, length + Math.random() * 160);
    c.stroke();
  }
}

function teeth(c: Ctx, cx: number, y: number, width: number, count: number, size: number, down: boolean) {
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count - 0.5;
    const x = cx + t * width;
    const reach = size * (0.6 + Math.random() * 0.6) * (down ? 1 : -1);
    const base = y + (down ? 1 : -1) * t * t * width * 0.35;
    c.fillStyle = `hsl(42 22% ${48 + Math.random() * 22}%)`;
    c.beginPath();
    c.moveTo(x - width / count / 2.3, base);
    c.lineTo(x + width / count / 2.3, base);
    c.lineTo(x + (Math.random() - 0.5) * 6, base + reach);
    c.fill();
  }
}

function cracks(c: Ctx, count: number, color: string) {
  c.strokeStyle = color;
  for (let i = 0; i < count; i++) {
    let x = W / 2 + (Math.random() - 0.5) * 340;
    let y = 160 + Math.random() * 480;
    c.lineWidth = 0.6 + Math.random() * 1.6;
    c.beginPath();
    c.moveTo(x, y);
    for (let k = 0; k < 6; k++) c.lineTo((x += (Math.random() - 0.5) * 44), (y += Math.random() * 26));
    c.stroke();
  }
}

const FACES: ((c: Ctx) => void)[] = [
  // หน้าซีด เบ้าตากลวง อ้าปากค้าง
  (c) => {
    blob(c, 320, 390, 250, 370, skin('#cfc8bd', '#7d756c'));
    cracks(c, 40, 'rgba(50,20,20,.5)');
    blob(c, 222, 320, 78, 92, HOLE, 0.2);
    blob(c, 418, 320, 78, 92, HOLE, -0.2);
    blob(c, 226, 330, 9, 9, [[0, '#fff'], [0.5, '#e8d9d0'], [1, 'rgba(255,255,255,0)']]);
    blob(c, 414, 330, 9, 9, [[0, '#fff'], [0.5, '#e8d9d0'], [1, 'rgba(255,255,255,0)']]);
    blob(c, 320, 590, 100, 170, HOLE);
    teeth(c, 320, 470, 120, 9, 34, true);
  },
  // ผมปิดหน้า เหลือตาข้างเดียวจ้อง
  (c) => {
    blob(c, 320, 400, 230, 350, skin('#a9adb0', '#565b62'));
    cracks(c, 25, 'rgba(20,20,40,.5)');
    blob(c, 400, 350, 92, 74, HOLE);
    blob(c, 400, 350, 58, 46, [[0, '#f4efe6'], [0.75, '#d9cfc2'], [0.95, '#8c2a22'], [1, 'rgba(90,10,10,0)']]);
    blob(c, 396, 352, 13, 13, [[0, '#000'], [0.8, '#000'], [1, 'rgba(0,0,0,0)']]);
    blob(c, 330, 600, 120, 26, HOLE, 0.12);
    strands(c, 150, 560, 600);
    c.globalCompositeOperation = 'destination-over';
    strands(c, 120, 640, 700);
    c.globalCompositeOperation = 'source-over';
  },
  // ไม่มีตา ปากฉีกถึงใบหู
  (c) => {
    blob(c, 320, 380, 220, 380, skin('#b89c8c', '#5e463d'), 0.16);
    cracks(c, 70, 'rgba(70,10,8,.55)');
    blob(c, 240, 290, 70, 34, [[0, 'rgba(60,30,26,.9)'], [1, 'rgba(60,30,26,0)']], 0.3);
    blob(c, 420, 310, 70, 34, [[0, 'rgba(60,30,26,.9)'], [1, 'rgba(60,30,26,0)']], -0.1);
    blob(c, 312, 550, 215, 130, HOLE, 0.16);
    teeth(c, 312, 478, 320, 19, 58, true);
    teeth(c, 306, 632, 280, 17, 52, false);
  },
];

let faces: HTMLCanvasElement[] | undefined;
const drawFaces = () =>
  FACES.map((draw) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    draw(canvas.getContext('2d')!);
    return canvas;
  });

export const prepareScares = () => void (faces ??= drawFaces());

export function showScare(variant: number) {
  prepareScares();
  const overlay = document.createElement('div');
  overlay.className = 'scare';
  const text = document.createElement('p');
  text.textContent = t('scare');
  overlay.append(faces![variant % faces!.length], text);
  document.body.append(overlay);
  overlay.firstElementChild!.animate(
    [{ transform: 'scale(.55)' }, { transform: 'scale(1.12)', offset: 0.14, easing: 'ease-out' }, { transform: 'scale(1.25)' }],
    { duration: jumpscare.showSec * 1000, fill: 'forwards' },
  );
  setTimeout(() => overlay.remove(), jumpscare.showSec * 1000);
}
