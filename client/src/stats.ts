// สถิติแบบไม่ระบุตัวตน (โปรเจกต์ analytics) สคริปต์โหลดไม่ได้เกมเล่นต่อได้ตามปกติ
declare global {
  interface Window {
    GameAnalytics?: { start(props: Record<string, string>): void; end(result: string): void };
  }
}

export const matchStarted = (mode: string) => window.GameAnalytics?.start({ mode });
/** ผู้เล่นคนนี้จบรอบ: ตาย ชนะ เสมอ หรือออก นับเฉพาะครั้งแรกของรอบ */
export const matchEnded = (result: 'win' | 'lose' | 'draw' | 'quit') => window.GameAnalytics?.end(result);
