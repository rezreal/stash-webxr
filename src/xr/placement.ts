// Where the panel stands, and its plane as published by window.stashXR.
// Pure math on plain vectors (WebXR conventions: metres, +Y up, a pose looks
// down its local -Z).
import type { StashXRScreen, Vec3 } from "../contract.ts";
import { CANVAS_H, CANVAS_W } from "../vrui/widgets.ts";

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const PANEL_W = 2.2;
export const PANEL_H = (PANEL_W * CANVAS_H) / CANVAS_W;

export interface Placement {
  centre: Vec3;
  /** rotation about +Y, radians; 0 = the panel faces +Z (stands at -Z) */
  yaw: number;
}

/** yaw of a pose's forward (-Z) direction projected on the floor; 0 when looking straight up/down */
export function headingYaw(q: Quat): number {
  // forward = q * (0,0,-1)
  const fx = -2 * (q.x * q.z + q.w * q.y);
  const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  if (Math.hypot(fx, fz) < 1e-6) return 0;
  // yaw 0 looks down -Z; positive yaw turns left (counter-clockwise from above)
  return Math.atan2(-fx, -fz);
}

/**
 * The panel `distance` metres ahead of the head along its heading, centre a
 * little below eye height (looking slightly down is more comfortable).
 */
export function placeInFront(head: Vec3, orientation: Quat, distance: number, drop = 0.12): Placement {
  const yaw = headingYaw(orientation);
  return {
    centre: { x: head.x - Math.sin(yaw) * distance, y: head.y - drop, z: head.z - Math.cos(yaw) * distance },
    yaw,
  };
}

export function screenOf(p: Placement, widthM = PANEL_W, heightM = PANEL_H): StashXRScreen {
  return {
    origin: { ...p.centre },
    right: { x: Math.cos(p.yaw), y: 0, z: -Math.sin(p.yaw) },
    up: { x: 0, y: 1, z: 0 },
    widthM,
    heightM,
    viewport: { width: CANVAS_W, height: CANVAS_H },
  };
}

/** a first placement before any viewer pose arrived: straight ahead at a seated-ish eye height */
export function defaultPlacement(floorY: number, distance: number): Placement {
  return { centre: { x: 0, y: floorY + 1.3, z: -distance }, yaw: 0 };
}
