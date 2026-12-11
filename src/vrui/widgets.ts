// The VR panel is one canvas (CANVAS_W x CANVAS_H px) shown on a flat quad.
// Each view is laid out as a flat list of widgets in canvas pixels; draw.ts
// paints them and hit.ts finds the one under a pointer. Layout is pure, so
// it is tested without a canvas or WebGL.
import type { NamedCount, SceneSummary, Shelf } from "../stash/scenes.ts";

export const CANVAS_W = 2048;
export const CANVAS_H = 1152;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type View = "browse" | "detail" | "filters" | "search" | "info";

export type Action =
  | { type: "shelf"; shelf: Shelf }
  | { type: "view"; view: View }
  | { type: "open"; sceneId: string }
  | { type: "play"; sceneId: string; startSec: number }
  | { type: "page"; delta: number }
  | { type: "sort" }
  | { type: "toggleTag"; tag: NamedCount }
  | { type: "togglePerformer"; performer: NamedCount }
  | { type: "rating"; value: number }
  | { type: "clearFilters" }
  | { type: "key"; key: string }
  | { type: "back" }
  | { type: "recenter" }
  | { type: "retry" }
  | { type: "exit" };

export type Tone = "text" | "muted" | "accent" | "error";

export type Widget =
  | { kind: "button"; rect: Rect; label: string; action: Action; active?: boolean; primary?: boolean; disabled?: boolean }
  | { kind: "chip"; rect: Rect; label: string; action: Action; active: boolean }
  | { kind: "tile"; rect: Rect; scene: SceneSummary; action: Action }
  | { kind: "text"; rect: Rect; text: string; size: number; tone?: Tone; bold?: boolean; align?: "left" | "center" | "right"; maxLines?: number }
  | { kind: "image"; rect: Rect; url: string | null }
  | { kind: "field"; rect: Rect; text: string; placeholder: string }
  | { kind: "box"; rect: Rect };

export function hasAction(w: Widget): w is Extract<Widget, { action: Action }> {
  return "action" in w && !(w.kind === "button" && w.disabled);
}

export function contains(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

/** the topmost actionable widget at canvas pixel (x, y) */
export function hitTest(widgets: readonly Widget[], x: number, y: number): Widget | undefined {
  for (let i = widgets.length - 1; i >= 0; i--) {
    const w = widgets[i]!;
    if (hasAction(w) && contains(w.rect, x, y)) return w;
  }
  return undefined;
}

/** texture coordinates (three.js: u right, v up, 0..1) -> canvas pixels; undefined off the panel */
export function uvToCanvas(u: number, v: number): { x: number; y: number } | undefined {
  if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return undefined;
  return { x: u * CANVAS_W, y: (1 - v) * CANVAS_H };
}

export function sameAction(a: Action | undefined, b: Action | undefined): boolean {
  if (!a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}
