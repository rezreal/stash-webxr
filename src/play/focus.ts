// Focus mode's pure parts: which part of the video frame screen() reports
// (frameRect), where HUD quads hang under the video screen, and how a ray's
// hit on a HUD maps to its canvas px. Rig-local like projection.ts: eyes at
// the origin, forward -Z, before the AR scale.
import type { Rect } from "../contract.ts";
import { FLAT, eyeFrame, eyeUv, screenSpec, shapeOf, type Projection } from "./projection.ts";

/**
 * The rectangle of the video frame (source px, top-left origin) that
 * screen()'s viewport shows. Flat: the whole frame (mono), the left half
 * (SBS) or the top half (top/bottom). 180° / 360°: the 90° x 90° crop of the
 * left / top eye straight ahead (its centre), the part the stand-in plane
 * spans. Its size is screen()'s viewport.
 */
export function frameRect(p: Projection, w: number, h: number): Rect {
  const W = w || 1920;
  const H = h || 1080;
  const uv = eyeUv(p, "left");
  const eye = eyeFrame(p, W, H);
  const x0 = uv.u0 * W;
  // v runs up, the rect's y down
  const y0 = (1 - uv.v0 - uv.dv) * H;
  if (shapeOf(p) === "flat") return { x: Math.round(x0), y: Math.round(y0), width: Math.round(eye.width), height: Math.round(eye.height) };
  const { viewport } = screenSpec(p, W, H);
  return {
    x: Math.round(x0 + eye.width / 2 - viewport.width / 2),
    y: Math.round(y0 + eye.height / 2 - viewport.height / 2),
    width: viewport.width,
    height: viewport.height,
  };
}

/** gap between the video screen's lower edge and the first HUD, and between HUDs */
export const HUD_GAP = 0.1;
/** on a sphere there is no lower edge: HUDs hang this far ahead, their top this far below the eyes */
export const SPHERE_HUD = { dist: 2.4, top: -0.5 };

export interface HudPlace {
  /** centre, rig-local */
  y: number;
  z: number;
  /** radians the top leans away (rotation.x = -tilt), so the quad faces the eyes */
  tilt: number;
  widthM: number;
  heightM: number;
}

/**
 * HUDs stacked under the video screen, each centred, `widthM` wide, as high
 * as its canvas's aspect says, tilted to face the eyes. `sizes` are canvas
 * px, oldest HUD first (it hangs highest).
 */
export function hudPlaces(p: Projection, videoW: number, videoH: number, huds: { widthM: number; canvasW: number; canvasH: number }[]): HudPlace[] {
  let dist: number;
  let top: number;
  if (shapeOf(p) === "flat") {
    const s = screenSpec(p, videoW, videoH);
    dist = FLAT.dist;
    top = s.centre.y - s.heightM / 2 - HUD_GAP;
  } else {
    dist = SPHERE_HUD.dist;
    top = SPHERE_HUD.top;
  }
  const out: HudPlace[] = [];
  for (const h of huds) {
    const widthM = h.widthM;
    const heightM = h.canvasW > 0 && h.canvasH > 0 ? (widthM * h.canvasH) / h.canvasW : widthM / 4;
    const tilt = Math.atan2(-(top - heightM / 2), dist);
    out.push({ y: top - (heightM / 2) * Math.cos(tilt), z: -dist + (heightM / 2) * Math.sin(tilt), tilt, widthM, heightM });
    top -= heightM * Math.cos(tilt) + HUD_GAP;
  }
  return out;
}

/** a ray's hit on a HUD quad (three.js uv: v up) -> canvas px (top-left origin); null off the quad */
export function hudPx(u: number, v: number, canvasW: number, canvasH: number): { x: number; y: number } | null {
  if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return null;
  return { x: Math.min(canvasW - 1, Math.floor(u * canvasW)), y: Math.min(canvasH - 1, Math.floor((1 - v) * canvasH)) };
}
