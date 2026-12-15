// How the in-VR player shows a scene: a flat screen (2D, or side-by-side
// 3D), or a sphere around you (180° or 360°, mono or stereo). The guess
// reads the file name and title, stash's tags and the frame's aspect; a
// per-scene choice (the console's View button) is kept with the scene in
// stash (play/sceneView.ts). Before 0.10 it was kept in the browser's
// localStorage; such a choice is moved to the scene the next time it plays.
// Also the sizes the player builds from it and what window.stashXR.screen()
// reports for it. Pure.

export type Projection = "flat" | "flat-sbs" | "180-sbs" | "180-mono" | "360-mono" | "360-tb";

/** the View button's cycle */
export const PROJECTIONS: Projection[] = ["flat", "flat-sbs", "180-sbs", "180-mono", "360-mono", "360-tb"];

export const PROJECTION_LABELS: Record<Projection, string> = {
  flat: "Flat 2D",
  "flat-sbs": "Flat 3D (SBS)",
  "180-sbs": "180° 3D (SBS)",
  "180-mono": "180° 2D",
  "360-mono": "360° 2D",
  "360-tb": "360° 3D (top/bottom)",
};

export type Shape = "flat" | "180" | "360";
export type Stereo = "mono" | "sbs" | "tb";

export function shapeOf(p: Projection): Shape {
  return p === "flat" || p === "flat-sbs" ? "flat" : p.startsWith("180") ? "180" : "360";
}

export function stereoOf(p: Projection): Stereo {
  return p.endsWith("-sbs") ? "sbs" : p.endsWith("-tb") ? "tb" : "mono";
}

export interface ProjectionHints {
  width: number | null;
  height: number | null;
  /** file basename, title, path: anything a VR file is usually named by */
  names: string[];
  tags: string[];
}

// tokens as VR files and tags spell them: "_180_", "180x180", "vr180",
// "360°", "_LR", "3dh", "TB", "OU" ...
const RX = {
  is360: /(^|[^0-9])360(°|x180|$|[^0-9])|\bvr360\b/,
  is180: /(^|[^0-9])(180|190|200)(°|x180|$|[^0-9])|\bvr180\b|\bfisheye\b|\bmkx2\d0\b/,
  tb: /\b(tb|ou|3dv|top[ _-]?bottom|over[ _-]?under)\b/,
  sbs: /\b(sbs|lr|3dh|half[ _-]?sbs|side[ _-]?by[ _-]?side)\b/,
  mono: /\b(mono|2d)\b/,
  vr: /\b(vr|virtual[ _-]?reality)\b/,
};

function norm(s: string): string {
  // "_" counts as a word boundary here: "Scene_LR_180" -> "scene lr 180"
  return s.toLowerCase().replace(/[_.]+/g, " ");
}

/** the guess for a scene that has no override */
export function guessProjection(h: ProjectionHints): Projection {
  const text = [...h.names, ...h.tags].map(norm).join(" | ");
  const aspect = h.width && h.height ? h.width / h.height : 16 / 9;
  const tb = RX.tb.test(text);
  const sbs = RX.sbs.test(text);
  const mono = RX.mono.test(text) && !sbs && !tb;
  if (RX.is360.test(text)) return tb || (!sbs && !mono && aspect < 1.4) ? "360-tb" : "360-mono";
  if (RX.is180.test(text)) return mono ? "180-mono" : "180-sbs";
  const vr = RX.vr.test(text);
  if (sbs && !vr) return "flat-sbs";
  // from the frame alone: 2:1 is the usual 180° side-by-side; much wider is flat SBS
  if (aspect >= 3) return "flat-sbs";
  if (aspect >= 1.95 && aspect < 2.1) return "180-sbs";
  if (vr) {
    if (aspect >= 0.9 && aspect <= 1.1) return "360-tb";
    return mono ? "180-mono" : "180-sbs";
  }
  return "flat";
}

export function nextProjection(p: Projection): Projection {
  return PROJECTIONS[(PROJECTIONS.indexOf(p) + 1) % PROJECTIONS.length]!;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const KEY = (sceneId: string) => `stash-webxr:projection:${sceneId}`;

export function loadOverride(storage: StorageLike | undefined, sceneId: string): Projection | null {
  try {
    const v = storage?.getItem(KEY(sceneId));
    return v && (PROJECTIONS as string[]).includes(v) ? (v as Projection) : null;
  } catch {
    return null;
  }
}

/** the old per-browser choice, once it moved to the scene's webxr_view field */
export function clearOverride(storage: StorageLike | undefined, sceneId: string): void {
  try {
    storage?.removeItem(KEY(sceneId));
  } catch {
    // nothing to clear
  }
}

/** saving the guess itself clears the override, so a better guess later wins */
export function saveOverride(storage: StorageLike | undefined, sceneId: string, p: Projection, guess: Projection): void {
  try {
    if (p === guess) storage?.removeItem(KEY(sceneId));
    else storage?.setItem(KEY(sceneId), p);
  } catch {
    // private mode, quota: the choice lasts for this session only
  }
}

/** one eye's picture in video px */
export function eyeFrame(p: Projection, w: number, h: number): { width: number; height: number } {
  const s = stereoOf(p);
  return { width: s === "sbs" ? w / 2 : w, height: s === "tb" ? h / 2 : h };
}

/** the flat screen: rig-local, eyes at the origin, facing +Z from -Z */
export const FLAT = {
  /** distance ahead of the eyes */
  dist: 3.4,
  maxW: 3.2,
  maxH: 2.0,
  /** centre above eye height, so the console under it does not cover its lower edge */
  lift: 0.4,
};

/** sphere radius for 180° / 360°: far enough that head movement barely shifts it */
export const SPHERE_R = 12;

export function flatSize(eyeAspect: number): { widthM: number; heightM: number } {
  const a = Number.isFinite(eyeAspect) && eyeAspect > 0 ? eyeAspect : 16 / 9;
  let widthM = FLAT.maxW;
  let heightM = widthM / a;
  if (heightM > FLAT.maxH) {
    heightM = FLAT.maxH;
    widthM = heightM * a;
  }
  return { widthM, heightM };
}

/**
 * What screen() reports while the player runs, rig-local (eyes at origin,
 * forward -Z): centre, size and the video px it shows. Flat: the screen
 * itself, viewport = one eye's picture. 180° / 360°: a stand-in plane
 * tangent to the sphere straight ahead, spanning ±45° (2 r wide and high),
 * viewport = the part of one eye's picture inside those 90° x 90°. Near its
 * edges a plane and an equirect picture disagree (tan vs angle), so gaze
 * points map exactly only along the centre lines.
 */
export function screenSpec(p: Projection, w: number, h: number): { centre: { y: number; z: number }; widthM: number; heightM: number; viewport: { width: number; height: number } } {
  const eye = eyeFrame(p, w || 1920, h || 1080);
  const shape = shapeOf(p);
  if (shape === "flat") {
    const { widthM, heightM } = flatSize(eye.width / eye.height);
    return { centre: { y: FLAT.lift, z: -FLAT.dist }, widthM, heightM, viewport: { width: Math.round(eye.width), height: Math.round(eye.height) } };
  }
  const hFov = shape === "180" ? 180 : 360;
  return {
    centre: { y: 0, z: -SPHERE_R },
    widthM: 2 * SPHERE_R,
    heightM: 2 * SPHERE_R,
    viewport: { width: Math.round((eye.width * 90) / hFov), height: Math.round((eye.height * 90) / 180) },
  };
}

/** texture coordinates one eye samples: u0..u0+du, v0..v0+dv (v up) */
export function eyeUv(p: Projection, eye: "left" | "right" | "mono"): { u0: number; du: number; v0: number; dv: number } {
  const s = stereoOf(p);
  if (s === "sbs") return { u0: eye === "right" ? 0.5 : 0, du: 0.5, v0: 0, dv: 1 };
  // top/bottom: the left eye is the top half (v up: 0.5..1)
  if (s === "tb") return { u0: 0, du: 1, v0: eye === "right" ? 0 : 0.5, dv: 0.5 };
  return { u0: 0, du: 1, v0: 0, dv: 1 };
}
