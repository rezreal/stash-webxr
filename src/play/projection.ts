// How the in-VR player shows a scene: a flat screen (2D, or side-by-side
// 3D), or a sphere around you (180° or 360°, mono or stereo). The guess
// reads the file name and title, stash's tags and the frame's aspect; a
// per-scene choice (the console's View button) is kept with the scene in
// stash (play/sceneView.ts). Before 0.10 it was kept in the browser's
// localStorage; such a choice is moved to the scene the next time it plays.
// Also the sizes the player builds from it and what window.stashXR.screen()
// reports for it. Pure.

export type Projection = "flat" | "flat-sbs" | "180-sbs" | "fisheye-sbs" | "180-mono" | "360-mono" | "360-tb";

/** the View button's cycle */
export const PROJECTIONS: Projection[] = ["flat", "flat-sbs", "180-sbs", "fisheye-sbs", "180-mono", "360-mono", "360-tb"];

export const PROJECTION_LABELS: Record<Projection, string> = {
  flat: "Flat 2D",
  "flat-sbs": "Flat 3D (SBS)",
  "180-sbs": "180° 3D (SBS)",
  "fisheye-sbs": "Fisheye 3D (SBS)",
  "180-mono": "180° 2D",
  "360-mono": "360° 2D",
  "360-tb": "360° 3D (top/bottom)",
};

export type Shape = "flat" | "180" | "360";
export type Stereo = "mono" | "sbs" | "tb";

/** fisheye counts as 180: a half sphere ahead (a little more, by its lens) */
export function shapeOf(p: Projection): Shape {
  return p === "flat" || p === "flat-sbs" ? "flat" : p.startsWith("360") ? "360" : "180";
}

/**
 * A fisheye frame: each eye's picture is a circle (inscribed in its half of
 * the frame) covering the lens's field of view, equidistant: the angle from
 * straight ahead grows evenly with the distance from the circle's centre.
 * VR studios shoot 180° to 220° lenses; the file name usually says which.
 */
export function isFisheye(p: Projection): boolean {
  return p === "fisheye-sbs";
}

/** the Lens button's cycle, degrees */
export const FISHEYE_FOVS = [180, 190, 200, 220] as const;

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
  // DeoVR / HereSphere / SLR names: _FISHEYE (180°), _FISHEYE190, _RF52 (190°), _MKX200, _MKX220, _VRCA220
  fisheye: /\bfisheye(\d{3})?\b|\bmkx2\d0\b|\brf52\b|\bvrca2\d0\b/,
  is360: /(^|[^0-9])360(°|x180|$|[^0-9])|\bvr360\b/,
  is180: /(^|[^0-9])(180|190|200)(°|x180|$|[^0-9])|\bvr180\b/,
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
  if (RX.fisheye.test(text)) return "fisheye-sbs";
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

/** a fisheye lens's field of view from the names (degrees); 190 when they do not say */
export function guessFov(h: Pick<ProjectionHints, "names" | "tags">): number {
  const text = [...h.names, ...h.tags].map(norm).join(" | ");
  const m = /\bfisheye(\d{3})\b|\b(?:mkx|vrca)(2\d0)\b/.exec(text);
  const n = m ? Number(m[1] ?? m[2]) : NaN;
  if (Number.isFinite(n) && n >= 150 && n <= 250) return n;
  if (/\brf52\b/.test(text)) return 190;
  if (/\bfisheye\b/.test(text)) return 180;
  return 190;
}

/** the next lens in FISHEYE_FOVS, wrapping */
export function nextFov(fov: number): number {
  const i = FISHEYE_FOVS.findIndex((f) => f > fov + 0.5);
  return FISHEYE_FOVS[i < 0 ? 0 : i]!;
}

/**
 * The inside of a sphere cap around straight ahead (-Z), radius r, out to
 * fov/2 from the centre, with each vertex's place in one eye's fisheye
 * circle as its uv (0..1, v up). Faces point inwards. Pure arrays, so it is
 * tested without three.js.
 */
export function fisheyeMesh(fovDeg: number, radius: number, rings = 48, segs = 96): { positions: Float32Array; uvs: Float32Array; indices: Uint32Array } {
  const maxTheta = (Math.min(Math.max(fovDeg, 90), 360) * Math.PI) / 360;
  const fov = (fovDeg * Math.PI) / 180;
  const cols = segs + 1;
  const positions = new Float32Array((rings + 1) * cols * 3);
  const uvs = new Float32Array((rings + 1) * cols * 2);
  for (let i = 0; i <= rings; i++) {
    const theta = (maxTheta * i) / rings;
    const rr = theta / fov; // 0.5 at the lens's edge
    for (let j = 0; j <= segs; j++) {
      const phi = (2 * Math.PI * j) / segs;
      const k = i * cols + j;
      // phi from +X (right) towards +Y (up); straight ahead is -Z
      positions[k * 3] = radius * Math.sin(theta) * Math.cos(phi);
      positions[k * 3 + 1] = radius * Math.sin(theta) * Math.sin(phi);
      positions[k * 3 + 2] = -radius * Math.cos(theta);
      uvs[k * 2] = 0.5 + rr * Math.cos(phi);
      uvs[k * 2 + 1] = 0.5 + rr * Math.sin(phi);
    }
  }
  const indices = new Uint32Array(rings * segs * 6);
  let n = 0;
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < segs; j++) {
      const a = i * cols + j;
      const b = a + cols;
      // counter-clockwise seen from the centre (three.js's front faces)
      indices[n++] = a;
      indices[n++] = b;
      indices[n++] = a + 1;
      indices[n++] = b;
      indices[n++] = b + 1;
      indices[n++] = a + 1;
    }
  return { positions, uvs, indices };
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

/**
 * How far the picture can be brought towards you (m, positive) or pushed
 * away (negative): the screen from 0.8 m to 9.4 m ahead; a sphere's centre
 * moved so straight ahead is 3 m to 18 m away.
 */
export function zoomRange(p: Projection): [number, number] {
  return shapeOf(p) === "flat" ? [-6, FLAT.dist - 0.8] : [-6, SPHERE_R - 3];
}

/**
 * screen()'s stand-in on a zoomed sphere: the plane moves with the sphere's
 * front and shrinks with it, so it still spans ±45° seen from the eyes.
 */
export function zoomedSpec<S extends { centre: { y: number; z: number }; widthM: number; heightM: number }>(p: Projection, spec: S, zoom: number): S {
  if (shapeOf(p) === "flat") return { ...spec, centre: { y: spec.centre.y, z: spec.centre.z + zoom } };
  const k = (SPHERE_R - zoom) / SPHERE_R;
  return { ...spec, centre: { y: spec.centre.y, z: spec.centre.z + zoom }, widthM: spec.widthM * k, heightM: spec.heightM * k };
}

export function clampZoom(p: Projection, z: number): number {
  const [a, b] = zoomRange(p);
  return Math.min(b, Math.max(a, Number.isFinite(z) ? z : 0));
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
export function screenSpec(p: Projection, w: number, h: number, fov = 190): { centre: { y: number; z: number }; widthM: number; heightM: number; viewport: { width: number; height: number } } {
  const eye = eyeFrame(p, w || 1920, h || 1080);
  const shape = shapeOf(p);
  if (shape === "flat") {
    const { widthM, heightM } = flatSize(eye.width / eye.height);
    return { centre: { y: FLAT.lift, z: -FLAT.dist }, widthM, heightM, viewport: { width: Math.round(eye.width), height: Math.round(eye.height) } };
  }
  // a fisheye's lens spans fov across its circle (equidistant: 90° is 90/fov of it), an equirect's 180° / 360° x 180°
  const fish = isFisheye(p) ? Math.min(Math.max(fov, 90), 360) : 0;
  const hFov = fish || (shape === "180" ? 180 : 360);
  const vFov = fish || 180;
  return {
    centre: { y: 0, z: -SPHERE_R },
    widthM: 2 * SPHERE_R,
    heightM: 2 * SPHERE_R,
    viewport: { width: Math.round((eye.width * 90) / hFov), height: Math.round((eye.height * 90) / vFov) },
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
