// The console panel is one canvas (CANVAS_W x CANVAS_H px) shown on a flat quad.
// Each view is laid out as a flat list of widgets in canvas pixels; draw.ts
// paints them and hit.ts finds the one under a pointer. Layout is pure, so
// it is tested without a canvas or WebGL.
import type { Named, NamedCount, Shelf } from "../stash/scenes.ts";

export const CANVAS_W = 2048;
export const CANVAS_H = 1152;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type View = "home" | "detail" | "filters" | "search" | "info" | "hands" | "player";

/** the in-VR player's console controls */
export type PlayerCmd =
  | { cmd: "toggle" }
  | { cmd: "skip"; delta: number }
  /** seek to where the bar was hit (the value act() gets) */
  | { cmd: "seekBar" }
  | { cmd: "seek"; sec: number }
  /** volume where the bar was hit */
  | { cmd: "volumeBar" }
  | { cmd: "mute" }
  | { cmd: "projection" }
  /** a fisheye's lens: 180 / 190 / 200 / 220° */
  | { cmd: "lens" }
  /** back to the picture's usual distance */
  | { cmd: "resetZoom" }
  /** spatial sound (stays with the scene) or as recorded */
  | { cmd: "sound" }
  /** what is cut out in passthrough: off / alpha mask / chroma key */
  | { cmd: "key" }
  /** the chroma key's settings panel, in place of the markers */
  | { cmd: "tuneKey" }
  | { cmd: "keyColor" }
  /** a chroma key slider: where its bar was hit */
  | { cmd: "chroma"; field: "similarity" | "smoothness" | "spill" }
  /** this scene with or without passthrough (kept with the scene) */
  | { cmd: "passthrough" }
  | { cmd: "hideConsole" };

export type Action =
  | { type: "view"; view: View }
  | { type: "open"; sceneId: string }
  | { type: "play"; sceneId: string; startSec: number }
  | { type: "page"; delta: number }
  | { type: "shelf"; shelf: Shelf }
  /** the Performers list on the shelves */
  | { type: "performers" }
  /** a performer picked (a card, or a name in a scene's details): the library, filtered to them */
  | { type: "showPerformer"; performer: Named }
  /** the Performers list: favourites only, or all */
  | { type: "favorites" }
  | { type: "sort" }
  | { type: "toggleTag"; tag: NamedCount }
  | { type: "togglePerformer"; performer: NamedCount }
  | { type: "rating"; value: number }
  | { type: "clearFilters" }
  | { type: "key"; key: string }
  | { type: "back" }
  | { type: "recenter" }
  | { type: "retry" }
  | { type: "exit" }
  /** the hand test view: forget its counts and events */
  | { type: "clearHandLog" }
  | { type: "player"; cmd: PlayerCmd }
  /** the room: the hall (VR) or your own room (passthrough) */
  | { type: "passthrough" }
  /** leave the player for the scene's details */
  | { type: "stopPlayer" };

export type Tone = "text" | "muted" | "accent" | "error";

export type Widget =
  | { kind: "button"; rect: Rect; label: string; action: Action; active?: boolean; primary?: boolean; disabled?: boolean }
  | { kind: "chip"; rect: Rect; label: string; action: Action; active: boolean }
  | { kind: "text"; rect: Rect; text: string; size: number; tone?: Tone; bold?: boolean; align?: "left" | "center" | "right"; maxLines?: number }
  | { kind: "image"; rect: Rect; url: string | null }
  | { kind: "field"; rect: Rect; text: string; placeholder: string }
  | { kind: "box"; rect: Rect }
  /** a bar: value 0..1 filled; ticks (0..1) drawn over it; select reports where along it */
  | { kind: "slider"; rect: Rect; value: number; action: Action; ticks?: number[] };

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

/** where along a slider canvas x is, 0..1 */
export function sliderValue(r: Rect, x: number): number {
  return Math.min(1, Math.max(0, (x - r.x) / r.w));
}

export function sameAction(a: Action | undefined, b: Action | undefined): boolean {
  if (!a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}
