// Where a gaze ray meets the video picture, for stashXR.gaze(). Works on the
// real projection (the meshes buildProjection makes), not on screen()'s
// stand-in plane: a flat screen, a 180° or 360° equirect sphere, a fisheye
// cap. The ray is given in the picture group's own frame (unscaled metres,
// forward -Z), so the thumbstick zoom and the AR scale are already in it:
// the app moves the ray, not the picture.
//
// Inside the picture: the pixel the ray hits, outsideDeg 0. Outside: the
// picture's edge point that is nearest IN ANGLE as seen from the ray's
// origin (searched along the edge), its pixel, and that angle. So the
// number reads the same on every projection and at every zoom. A 360°
// picture has no edge: always inside.
//
// Pixels are in one eye's picture (the left eye's for side-by-side /
// top-bottom, whose top-left is the frame's), (0,0) at its top-left,
// clamped to [0, width] x [0, height]. Pure (no three.js).

import { FLAT, SPHERE_R, eyeFrame, flatSize, isFisheye, shapeOf, type Projection } from "./projection.ts";

export interface V3 {
  x: number;
  y: number;
  z: number;
}

export interface GazePicture {
  projection: Projection;
  /** the video frame, px */
  width: number;
  height: number;
  /** a fisheye lens's field of view, degrees */
  fov: number;
}

export interface GazeHit {
  x: number;
  y: number;
  outsideDeg: number;
}

const DEG = 180 / Math.PI;
const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (a: V3) => Math.hypot(a.x, a.y, a.z);
const unit = (a: V3): V3 => {
  const l = len(a) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** the angle (degrees) at o between direction d (unit) and point q */
function angleTo(o: V3, d: V3, q: V3): number {
  const v = sub(q, o);
  const l = len(v);
  if (l === 0) return 0;
  return Math.acos(clamp(dot(d, v) / l, -1, 1)) * DEG;
}

/**
 * The point of a closed edge curve (s in [0, 1)) nearest in angle to the ray:
 * coarse samples, then a golden-section search around the best one.
 */
function nearestOnEdge(o: V3, d: V3, edge: (s: number) => V3, samples = 192): { s: number; deg: number } {
  let best = 0;
  let bestDeg = Infinity;
  for (let i = 0; i < samples; i++) {
    const deg = angleTo(o, d, edge(i / samples));
    if (deg < bestDeg) {
      bestDeg = deg;
      best = i / samples;
    }
  }
  const f = (s: number) => angleTo(o, d, edge(((s % 1) + 1) % 1));
  let a = best - 1 / samples;
  let b = best + 1 / samples;
  const g = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 40; i++) {
    const c = b - g * (b - a);
    const e = a + g * (b - a);
    if (f(c) < f(e)) b = e;
    else a = c;
  }
  const s = (((a + b) / 2) % 1 + 1) % 1;
  const deg = f(s);
  return deg < bestDeg ? { s, deg } : { s: best, deg: bestDeg };
}

/** where a ray from inside the sphere (radius r, centre at the origin) leaves it; unit direction from the centre */
function sphereExit(o: V3, d: V3, r: number): V3 {
  const b = dot(o, d);
  const c = dot(o, o) - r * r;
  const disc = b * b - c;
  if (disc < 0) return d;
  const t = -b + Math.sqrt(disc);
  return unit({ x: o.x + t * d.x, y: o.y + t * d.y, z: o.z + t * d.z });
}

/** equirect: a direction from the sphere's centre to (u, row) in 0..1, row 0 at the top; null where a 180° picture has none */
function equirectUv(p: V3, full: boolean): { u: number; row: number } | null {
  const row = Math.acos(clamp(p.y, -1, 1)) / Math.PI;
  const a = Math.atan2(p.z, p.x);
  if (full) {
    // u = 0.5 straight ahead (-Z, a = -π/2), growing to the right
    let u = (a + Math.PI / 2) / (2 * Math.PI) + 0.5;
    u -= Math.floor(u);
    return { u, row };
  }
  if (a > 0) return null; // behind: z > 0
  return { u: (a + Math.PI) / Math.PI, row };
}

/** fisheye (equidistant): a direction from the centre to the eye picture's (u, row) in 0..1, row 0 at the top */
function fisheyeUv(p: V3, fovRad: number): { u: number; row: number; theta: number } {
  const theta = Math.acos(clamp(-p.z, -1, 1));
  const phi = Math.atan2(p.y, p.x);
  const r = theta / fovRad;
  return { u: 0.5 + r * Math.cos(phi), row: 0.5 - r * Math.sin(phi), theta };
}

/**
 * The gaze on the picture. o / d: the ray in the picture group's frame
 * (metres, unscaled; d need not be unit).
 */
export function gazeOnPicture(o: V3, dIn: V3, pic: GazePicture): GazeHit {
  const d = unit(dIn);
  const eye = eyeFrame(pic.projection, pic.width || 1920, pic.height || 1080);
  const px = (u: number, row: number, deg: number): GazeHit => ({
    x: clamp(u, 0, 1) * eye.width,
    y: clamp(row, 0, 1) * eye.height,
    outsideDeg: deg,
  });
  const shape = shapeOf(pic.projection);

  if (shape === "flat") {
    const { widthM, heightM } = flatSize(eye.width / eye.height);
    const cy = FLAT.lift;
    const cz = -FLAT.dist;
    const toPx = (q: V3) => px((q.x + widthM / 2) / widthM, (cy + heightM / 2 - q.y) / heightM, 0);
    if (d.z !== 0) {
      const t = (cz - o.z) / d.z;
      if (t > 0) {
        const q = { x: o.x + t * d.x, y: o.y + t * d.y, z: cz };
        if (Math.abs(q.x) <= widthM / 2 && Math.abs(q.y - cy) <= heightM / 2) return toPx(q);
      }
    }
    // the rectangle's edge, once round: top, right, bottom, left
    const per = 2 * (widthM + heightM);
    const edge = (s: number): V3 => {
      let k = s * per;
      const x0 = -widthM / 2;
      const y1 = cy + heightM / 2;
      if (k < widthM) return { x: x0 + k, y: y1, z: cz };
      k -= widthM;
      if (k < heightM) return { x: widthM / 2, y: y1 - k, z: cz };
      k -= heightM;
      if (k < widthM) return { x: widthM / 2 - k, y: y1 - heightM, z: cz };
      k -= widthM;
      return { x: x0, y: y1 - heightM + k, z: cz };
    };
    const n = nearestOnEdge(o, d, edge);
    const hit = toPx(edge(n.s));
    return { ...hit, outsideDeg: n.deg };
  }

  const p = sphereExit(o, d, SPHERE_R);

  if (isFisheye(pic.projection)) {
    const fov = (clamp(pic.fov, 90, 360) * Math.PI) / 180;
    const f = fisheyeUv(p, fov);
    if (f.theta <= fov / 2) return px(f.u, f.row, 0);
    // the lens circle's rim
    const t0 = fov / 2;
    const edge = (s: number): V3 => {
      const phi = 2 * Math.PI * s;
      return { x: SPHERE_R * Math.sin(t0) * Math.cos(phi), y: SPHERE_R * Math.sin(t0) * Math.sin(phi), z: -SPHERE_R * Math.cos(t0) };
    };
    const n = nearestOnEdge(o, d, edge);
    const r = fisheyeUv(unit(edge(n.s)), fov);
    return px(r.u, r.row, n.deg);
  }

  const full = shape === "360";
  const e = equirectUv(p, full);
  if (e) return px(e.u, e.row, 0);
  // a 180° picture's edge: the great circle between front and back (z = 0)
  const edge = (s: number): V3 => {
    const a = 2 * Math.PI * s;
    return { x: SPHERE_R * Math.cos(a), y: SPHERE_R * Math.sin(a), z: 0 };
  };
  const n = nearestOnEdge(o, d, edge);
  const q = unit(edge(n.s));
  // on the edge itself atan2(0, x) is 0 or π: left edge u 0, right edge u 1
  const row = Math.acos(clamp(q.y, -1, 1)) / Math.PI;
  return px(q.x < 0 ? 0 : 1, row, n.deg);
}
