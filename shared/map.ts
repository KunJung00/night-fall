import data from './map.json' with { type: 'json' };

/** กล่องทึบแนวแกน: x,z = จุดกลาง, w,d = กว้าง/ลึก, h = สูงจากพื้น */
export interface Box {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  kind: string;
}

export interface Point {
  x: number;
  z: number;
}

export interface GameMap {
  size: number;
  boxes: Box[];
  spawns: Point[];
  rifleSpots: Point[];
  medSpots: Point[];
  scareSpots: Point[];
}

export const map: GameMap = data;
