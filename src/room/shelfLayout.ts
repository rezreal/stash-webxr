// Where every cover card stands in the library room. Pure.
//
// The room is laid out around the viewer (rig origin, facing -Z, yaw 0;
// positive yaw turns left, like placement.ts). One wall of floating shelves
// curves around the front at SHELF_R: a page of 18 columns x 4 rows, about
// 140° wide, centred straight ahead. It shows whichever list the console
// picked (library, search results, Continue watching, Recently played).
// Covers fill row by row, left to right, like reading.
// The rows sit above the console's top edge, so it never hides a cover.
//
// Each card has an atlas cell (CELL_W x CELL_H px in an ATLAS px square
// texture): 0..71.

export const SHELF_R = 3.0;
export const CARD_W = 0.36;
export const CARD_H = (CARD_W * 9) / 16;
const GAP = 0.05;
/** angle between neighbouring columns, radians */
export const COL_STEP = (CARD_W + GAP) / SHELF_R;

export const ATLAS = 2048;
export const CELL_W = 256;
export const CELL_H = 144;
export const ATLAS_COLS = ATLAS / CELL_W; // 8
export const ATLAS_ROWS = Math.floor(ATLAS / CELL_H); // 14

export type BayId = "library";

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
  { id: "library", label: "LIBRARY", cols: 18, rows: [0.6, 0.6 - ROW_PITCH, 0.6 - 2 * ROW_PITCH, 0.6 - 3 * ROW_PITCH], startYaw: centred(0, 18), dir: -1, firstCell: 0 },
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
  const col = index % b.cols;
  const row = Math.floor(index / b.cols);
  return { bay: bayId, index, yaw: b.startYaw + b.dir * col * COL_STEP, dy: b.rows[row]!, cell: b.firstCell + index };
}

/** slots to skip so a list shorter than one row stands in the middle of the top row */
export function centredShift(cols: number, n: number): number {
  return n < cols ? Math.floor((cols - n) / 2) : 0;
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
export function coverCrop(w: number, h: number, focusY = 0.5): { sx: number; sy: number; sw: number; sh: number } {
  const x0 = 0;
  let ww = w;
  if (w / h >= 1.95) ww = w / 2;
  const target = 16 / 9;
  if (ww / h > target) {
    const sw = h * target;
    return { sx: x0 + (ww - sw) / 2, sy: 0, sw, sh: h };
  }
  const sh = ww / target;
  // centred on focusY, kept inside the image
  const sy = Math.min(h - sh, Math.max(0, h * focusY - sh / 2));
  return { sx: x0, sy, sw: ww, sh };
}
