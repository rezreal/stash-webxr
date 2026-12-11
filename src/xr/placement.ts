// Where the room stands. Everything (room, shelves, console) hangs off one
// rig: centred under the viewer's head, turned to their heading, shelves and
// console at heights relative to their eyes. Re-centre moves the rig again.
// Pure math on plain vectors (WebXR conventions: metres, +Y up, a pose looks
// down its local -Z; yaw 0 looks down -Z, positive yaw turns left).
import type { Vec3 } from "../contract.ts";
import { CANVAS_H, CANVAS_W } from "../vrui/widgets.ts";

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** the console panel: width, distance, below the eyes, tilted back */
export const PANEL_W = 1.2;
export const PANEL_H = (PANEL_W * CANVAS_H) / CANVAS_W;
export const CONSOLE_DIST = 1.05;
export const CONSOLE_DROP = 0.5;
/** radians; the console's top leans away like a desk screen, facing the eyes */
export const CONSOLE_TILT = 0.32;

/** eye height is kept between these above the floor (sitting low .. standing tall) */
const EYE_MIN = 0.9;
const EYE_MAX = 2.0;

export interface Rig {
  /** floor point under the head */
  x: number;
  z: number;
  floorY: number;
  yaw: number;
  /** eye height above the floor */
  eye: number;
}

/** yaw of a pose's forward (-Z) direction projected on the floor; 0 when looking straight up/down */
export function headingYaw(q: Quat): number {
  // forward = q * (0,0,-1)
  const fx = -2 * (q.x * q.z + q.w * q.y);
  const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  if (Math.hypot(fx, fz) < 1e-6) return 0;
  return Math.atan2(-fx, -fz);
}

export function rigFromPose(head: Vec3, orientation: Quat, floorY: number): Rig {
  const eye = Math.min(EYE_MAX, Math.max(EYE_MIN, head.y - floorY));
  return { x: head.x, z: head.z, floorY, yaw: headingYaw(orientation), eye };
}

/** before the first pose: at the origin, facing -Z, a seated-ish eye height */
export function defaultRig(floorY: number): Rig {
  return { x: 0, z: 0, floorY, yaw: 0, eye: 1.3 };
}
