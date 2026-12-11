// Where every cover card stands in the library room. Pure.
//
// The room is laid out around the viewer (rig origin, facing -Z, yaw 0;
// positive yaw turns left, like placement.ts). Floating shelves curve
// around at SHELF_R:
//   front (yaw 0)          Continue watching, 6 x 2
//   right (yaw -62°)       Recently played, 6 x 2
//   left, round the back   Library, one page of 22 x 4
// Library columns run from near the front leftwards, so the order reads
// "around the room"; within a column, top to bottom.
//
// Each card has an atlas cell (CELL_W x CELL_H px in an ATLAS px square
// texture): library 0..87, continue 88..99, recent 100..111.

export const SHELF_R = 3.0;
export const CARD_W = 0.36;
export const CARD_H = (CARD_W * 9) / 16;
const GAP = 0.05;
/** angle between neighbouring columns, radians */
export const COL_STEP = (CARD_W + GAP) / SHELF_R;
const DEG = Math.PI / 180;

export const ATLAS = 2048;
export const CELL_W = 256;
export const CELL_H = 144;
export const ATLAS_COLS = ATLAS / CELL_W; // 8
export const ATLAS_ROWS = Math.floor(ATLAS / CELL_H); // 14

export type BayId = "continue" | "recent" | "library";

export interface Bay {
  id: BayId;
  label: string;
  cols: number;
  /** card centre heights relative to eye height, top row first */
  rows: number[];
  /** yaw of the first column's centre */
  startYaw: number;
  /** +1: columns go left (increasing yaw), -1: right */
  dir: 1 | -1;
  firstCell: number;
}

const ROW_PITCH = 0.29;

function centred(centreYaw: number, cols: number): number {
  return centreYaw + ((cols - 1) / 2) * COL_STEP;
}

export const BAYS: Bay[] = [
  { id: "library", label: "LIBRARY", cols: 22, rows: [0.25, 0.25 - ROW_PITCH, 0.25 - 2 * ROW_PITCH, 0.25 - 3 * ROW_PITCH], startYaw: 38 * DEG, dir: 1, firstCell: 0 },
  // front and right sit higher: the console stands in front, below eye level
  { id: "continue", label: "CONTINUE WATCHING", cols: 6, rows: [0.35, 0.06], startYaw: centred(0, 6), dir: -1, firstCell: 88 },
  { id: "recent", label: "RECENTLY PLAYED", cols: 6, rows: [0.35, 0.06], startYaw: centred(-62 * DEG, 6), dir: -1, firstCell: 100 },
];

export function bay(id: BayId): Bay {
  return BAYS.find((b) => b.id === id)!;
}

export function capacity(id: BayId): number {
  const b = bay(id);
  return b.cols * b.rows.length;
}

export interface Slot {
  bay: BayId;
  /** position in the bay's list */
  index: number;
  /** yaw of the card's centre (it faces the viewer) */
  yaw: number;
  /** card centre height relative to eye height */
  dy: number;
  cell: number;
}

export function slot(bayId: BayId, index: number): Slot {
  const b = bay(bayId);
  const rows = b.rows.length;
  const col = Math.floor(index / rows);
  const row = index % rows;
  return { bay: bayId, index, yaw: b.startYaw + b.dir * col * COL_STEP, dy: b.rows[row]!, cell: b.firstCell + index };
}

export function allSlots(): Slot[] {
  const out: Slot[] = [];
  for (const b of BAYS) for (let i = 0; i < capacity(b.id); i++) out.push(slot(b.id, i));
  return out;
}

/** rig-local position of a point at `yaw` on a circle of radius r around the viewer */
export function onCircle(yaw: number, r: number): { x: number; z: number } {
  return { x: -Math.sin(yaw) * r, z: -Math.cos(yaw) * r };
}

/** a bay's angular extent [min, max] (card edges included), for shelf boards and labels */
export function bayArc(id: BayId): { min: number; max: number; centre: number } {
  const b = bay(id);
  const a = b.startYaw;
  const z = b.startYaw + b.dir * (b.cols - 1) * COL_STEP;
  const half = CARD_W / 2 / SHELF_R + 0.02;
  const min = Math.min(a, z) - half;
  const max = Math.max(a, z) + half;
  return { min, max, centre: (min + max) / 2 };
}

/** the atlas cell's texture coordinates: offset (bottom-left, v up) and size, inset by `pad` px */
export function cellUv(cell: number, pad = 2): { u: number; v: number; w: number; h: number } {
  const col = cell % ATLAS_COLS;
  const row = Math.floor(cell / ATLAS_COLS);
  return {
    u: (col * CELL_W + pad) / ATLAS,
    v: 1 - ((row + 1) * CELL_H - pad) / ATLAS,
    w: (CELL_W - 2 * pad) / ATLAS,
    h: (CELL_H - 2 * pad) / ATLAS,
  };
}

/** canvas pixel rect of a cell */
export function cellRect(cell: number): { x: number; y: number; w: number; h: number } {
  return { x: (cell % ATLAS_COLS) * CELL_W, y: Math.floor(cell / ATLAS_COLS) * CELL_H, w: CELL_W, h: CELL_H };
}

/**
 * Source crop for a screenshot: cover-fit to 16:9. Side-by-side VR frames
 * (aspect >= 1.95: 2:1 for 180°, 32:9 for flat SBS) show only the left eye.
 */
export function coverCrop(w: number, h: number): { sx: number; sy: number; sw: number; sh: number } {
  const x0 = 0;
  let ww = w;
  if (w / h >= 1.95) ww = w / 2;
  const target = 16 / 9;
  if (ww / h > target) {
    const sw = h * target;
    return { sx: x0 + (ww - sw) / 2, sy: 0, sw, sh: h };
  }
  const sh = ww / target;
  return { sx: x0, sy: (h - sh) / 2, sw: ww, sh };
}
