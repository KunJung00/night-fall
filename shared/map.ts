import data from './map.json' with { type: 'json' };

/** กล่องทึบแนวแกน: x,z = จุดกลาง, w,d = กว้าง/ลึก, y = ความสูงของฐาน (ไม่ใส่ = พื้น), h = ความสูงของตัวกล่อง */
export interface Box {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  y?: number;
  kind: string;
}

export interface Point {
  x: number;
  z: number;
  y?: number;
}

/** พื้นที่ในอาคาร: เสียงก้องต่างจากกลางแจ้ง */
export interface Zone {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface GameMap {
  size: number;
  boxes: Box[];
  indoor?: Zone[];
  spawns: Point[];
  rifleSpots: Point[]; // จุดปืนยาว
  medSpots: Point[]; // จุดยาและของแต่งปืน
  scareSpots: Point[];
}

export const bottomOf = (b: Box) => b.y ?? 0;
export const topOf = (b: Box) => (b.y ?? 0) + b.h;

export const map: GameMap = data;
