// จำนวนคนที่เปิดเกมอยู่ตอนนี้ เซิร์ฟเวอร์ส่งตัวเลขมาเองเมื่อมีคนเข้าออก
const PING = 30_000;

export function watchOnline(report: (count: number | undefined) => void) {
  let id = localStorage.getItem('onlineId');
  if (!id) localStorage.setItem('onlineId', (id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('')));
  let wait = 5000;

  const open = () => {
    const url = new URL(`/online?id=${id}`, location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url);
    let beat: ReturnType<typeof setInterval> | undefined;
    socket.onopen = () => (beat = setInterval(() => socket.send('ping'), PING));
    socket.onmessage = ({ data }) => {
      if (data === 'pong') return;
      wait = 5000;
      report(Number(data));
    };
    socket.onclose = () => {
      clearInterval(beat);
      report(undefined);
      // ถอยห่างขึ้นเรื่อย ๆ ไม่ให้กินโควตาตอนเซิร์ฟเวอร์มีปัญหา
      setTimeout(open, wait);
      wait = Math.min(wait * 2, 300_000);
    };
  };
  open();
}
