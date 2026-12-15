// The library hall: a round room (radius ROOM_R) in the session's palette
// (theme/palette.ts) - with stash's dark theme a dim lounge lit by its
// accent, with the clinical palette the pale white hall it always was.
//
// Walls of tall panels, darker below and lighter above, with soft light
// seams between some of them; a cove of light under the closed ceiling and
// a ring light with a halo; a glowing skirt where wall meets floor; a floor
// with a pool of light under the ring, faint rings and a scale of ticks
// round its edge; the low platform you stand on, its edge lit with a halo
// and a slowly turning dashed ring; and motes of light drifting in the air.
//
// Cheap on a standalone headset's GPU: the walls, floor and lights are
// unlit (their shading painted into canvas textures once), glows are
// additive quads (blended normally on a light palette, where adding light
// would only wash out), ~15 draw calls, no shadows, no post-processing.
//
// Rig-local: the group sits at floor height; the viewer stands at its origin.
// In passthrough (AR) only the lights stay: the real room is the hall.
import * as THREE from "three";
import { CLINICAL, type RoomColors, type XRPalette } from "../theme/palette.ts";

export const ROOM_R = 4.2;
const ROOM_H = 3.4;
const RING_R = 2.3;
const PLAT_R = 0.865;
const SEAMS = 12;
const PANELS = 48;
const MOTES = 220;

export interface World {
  group: THREE.Group;
  update(timeSec: number): void;
  /** the hall's brightness, 0..1 (1 = as built): dimmed like a cinema while a scene plays */
  dim(k: number): void;
  dispose(): void;
}

function canvas(w: number, h: number): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext("2d")! };
}

function tex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** the wall: tall panels, darker below, lighter above, two horizontal reveals */
function wallTexture(r: RoomColors, dark: boolean): THREE.CanvasTexture {
  const W = 2048;
  const H = 512;
  const { c, ctx } = canvas(W, H);
  const g = ctx.createLinearGradient(0, H, 0, 0);
  g.addColorStop(0, r.wallBottom);
  g.addColorStop(0.55, r.wallTop);
  g.addColorStop(1, r.wallTop);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // panel grooves: a dark line and a faint highlight beside it
  const pw = W / PANELS;
  for (let i = 0; i < PANELS; i++) {
    const x = Math.round(i * pw);
    ctx.globalAlpha = dark ? 0.75 : 0.5;
    ctx.fillStyle = r.wallGroove;
    ctx.fillRect(x, 0, 3, H);
    ctx.globalAlpha = dark ? 0.06 : 0.5;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x + 3, 0, 1, H);
  }
  // reveals at dado and frieze height
  for (const v of [0.2, 0.86]) {
    const y = Math.round(H * (1 - v));
    ctx.globalAlpha = dark ? 0.8 : 0.45;
    ctx.fillStyle = r.wallGroove;
    ctx.fillRect(0, y, W, 4);
    ctx.globalAlpha = dark ? 0.07 : 0.5;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, y + 4, W, 1);
  }
  ctx.globalAlpha = 1;
  const t = tex(c);
  t.anisotropy = 4;
  return t;
}

/** the floor: centre to edge, a pool of light under the ring, faint rings, a scale of ticks */
function floorTexture(r: RoomColors, dark: boolean): THREE.CanvasTexture {
  const S = 1024;
  const h = S / 2;
  const { c, ctx } = canvas(S, S);
  const g = ctx.createRadialGradient(h, h, 0, h, h, h);
  g.addColorStop(0, r.floorCentre);
  g.addColorStop(0.7, r.floorCentre);
  g.addColorStop(1, r.floorEdge);
  ctx.fillStyle = r.floorEdge;
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const px = (m: number) => (m / ROOM_R) * h;
  // the ring light's pool
  const pool = ctx.createRadialGradient(h, h, px(RING_R - 0.9), h, h, px(RING_R + 0.9));
  pool.addColorStop(0, "rgba(0,0,0,0)");
  pool.addColorStop(0.5, r.glow);
  pool.addColorStop(1, "rgba(0,0,0,0)");
  ctx.globalAlpha = dark ? 0.2 : 0.35;
  ctx.fillStyle = pool;
  ctx.fillRect(0, 0, S, S);
  // rings
  ctx.strokeStyle = r.accent;
  ctx.lineWidth = 2;
  ctx.globalAlpha = dark ? 0.14 : 0.16;
  for (let m = 1.4; m < ROOM_R - 0.3; m += 0.45) {
    ctx.beginPath();
    ctx.arc(h, h, px(m), 0, Math.PI * 2);
    ctx.stroke();
  }
  // a scale of ticks round the edge
  ctx.globalAlpha = dark ? 0.35 : 0.3;
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    const long = i % 10 === 0;
    const r0 = px(ROOM_R - (long ? 0.55 : 0.4));
    const r1 = px(ROOM_R - 0.25);
    ctx.lineWidth = long ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(h + Math.cos(a) * r0, h + Math.sin(a) * r0);
    ctx.lineTo(h + Math.cos(a) * r1, h + Math.sin(a) * r1);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const t = tex(c);
  t.anisotropy = 4;
  return t;
}

/** white, fading out toward both ends along y (and across x when `soft`) */
function streakTexture(soft: boolean): THREE.CanvasTexture {
  const W = soft ? 64 : 4;
  const H = 256;
  const { c, ctx } = canvas(W, H);
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const v = Math.sin((y / (H - 1)) * Math.PI);
    for (let x = 0; x < W; x++) {
      const u = soft ? Math.exp(-Math.pow(((x + 0.5) / W - 0.5) * 5, 2)) : 1;
      const i = (y * W + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * Math.pow(v, 1.5) * u);
    }
  }
  ctx.putImageData(img, 0, 0);
  return tex(c, false);
}

/** a vertical fade: opaque at the top (or bottom), clear at the other end */
function fadeTexture(fromTop: boolean): THREE.CanvasTexture {
  const { c, ctx } = canvas(4, 128);
  const g = ctx.createLinearGradient(0, fromTop ? 0 : 128, 0, fromTop ? 128 : 0);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.45)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 128);
  return tex(c, false);
}

/** a soft ring of light at `radius` (a fraction of the quad's half size) */
function haloTexture(radius: number, width: number): THREE.CanvasTexture {
  const S = 512;
  const h = S / 2;
  const { c, ctx } = canvas(S, S);
  const g = ctx.createRadialGradient(h, h, Math.max(0, (radius - width) * h), h, h, Math.min(h, (radius + width) * h));
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.5, "rgba(255,255,255,1)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return tex(c, false);
}

function moteTexture(): THREE.CanvasTexture {
  const { c, ctx } = canvas(32, 32);
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.5)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  return tex(c, false);
}

function dashTexture(accent: string): THREE.CanvasTexture {
  const { c, ctx } = canvas(1024, 8);
  for (let x = 0; x < 1024; x += 32) {
    ctx.globalAlpha = x % 128 === 0 ? 1 : 0.45;
    ctx.fillStyle = accent;
    ctx.fillRect(x, 0, 18, 8);
  }
  return tex(c);
}

export function createWorld(opts: { passthrough?: boolean; palette?: XRPalette } = {}): World {
  const pal = opts.palette ?? CLINICAL;
  const r = pal.room;
  const dark = pal.dark;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(d: T): T => (disposables.push(d), d);
  // glows add light on a dark hall; on a light one they'd only wash out
  const glowBlend = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
  const glowMat = (color: string, map: THREE.Texture, opacity: number, side: THREE.Side = THREE.FrontSide) =>
    keep(new THREE.MeshBasicMaterial({ color, map, transparent: true, opacity, depthWrite: false, blending: glowBlend, side, toneMapped: false }));

  // lights: for the shelves and the console's stand (the hall itself is unlit)
  group.add(new THREE.HemisphereLight(r.hemiSky, r.hemiGround, r.hemiIntensity));
  const sun = new THREE.DirectionalLight("#ffffff", r.sunIntensity);
  sun.position.set(1, 3, 2);
  group.add(sun);

  // --- walls, ceiling ---------------------------------------------------
  const wallTex = keep(wallTexture(r, dark));
  const wall = new THREE.Mesh(keep(new THREE.CylinderGeometry(ROOM_R, ROOM_R, ROOM_H, 96, 1, true)), keep(new THREE.MeshBasicMaterial({ map: wallTex, side: THREE.BackSide })));
  wall.position.y = ROOM_H / 2;
  group.add(wall);

  const ceil = new THREE.Mesh(keep(new THREE.CircleGeometry(ROOM_R, 96)), keep(new THREE.MeshBasicMaterial({ color: r.ceiling, side: THREE.DoubleSide })));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = ROOM_H;
  group.add(ceil);

  // the cove: light washing down the wall from under the ceiling
  const cove = new THREE.Mesh(keep(new THREE.CylinderGeometry(ROOM_R - 0.01, ROOM_R - 0.01, 0.7, 96, 1, true)), glowMat(r.glow, keep(fadeTexture(true)), dark ? 0.2 : 0.55, THREE.BackSide));
  cove.position.y = ROOM_H - 0.35;
  group.add(cove);

  // the ring light and its halo on the ceiling
  const ringLight = new THREE.Mesh(keep(new THREE.TorusGeometry(RING_R, 0.03, 12, 128)), keep(new THREE.MeshBasicMaterial({ color: r.glow, toneMapped: false })));
  ringLight.rotation.x = Math.PI / 2;
  ringLight.position.y = ROOM_H - 0.12;
  group.add(ringLight);
  const haloSize = (RING_R + 0.8) * 2;
  const ringHalo = new THREE.Mesh(keep(new THREE.PlaneGeometry(haloSize, haloSize)), glowMat(r.glow, keep(haloTexture(RING_R / (haloSize / 2), 0.22)), dark ? 0.55 : 0.6, THREE.DoubleSide));
  ringHalo.rotation.x = Math.PI / 2;
  ringHalo.position.y = ROOM_H - 0.02;
  group.add(ringHalo);

  // --- light seams between some of the wall's panels, each with a halo --
  const seamMat = glowMat(r.accent, keep(streakTexture(false)), dark ? 0.95 : 0.75);
  const seamHaloMat = glowMat(r.accent, keep(streakTexture(true)), dark ? 0.35 : 0.25);
  const seamGeo = keep(new THREE.PlaneGeometry(0.014, ROOM_H - 0.4));
  const seamHaloGeo = keep(new THREE.PlaneGeometry(0.26, ROOM_H - 0.2));
  const seams = new THREE.InstancedMesh(seamGeo, seamMat, SEAMS);
  const seamHalos = new THREE.InstancedMesh(seamHaloGeo, seamHaloMat, SEAMS);
  const m = new THREE.Matrix4();
  for (let i = 0; i < SEAMS; i++) {
    const a = (i / SEAMS) * Math.PI * 2;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, 0));
    m.compose(new THREE.Vector3(-Math.sin(a) * (ROOM_R - 0.012), ROOM_H / 2, -Math.cos(a) * (ROOM_R - 0.012)), q, new THREE.Vector3(1, 1, 1));
    seams.setMatrixAt(i, m);
    m.compose(new THREE.Vector3(-Math.sin(a) * (ROOM_R - 0.02), ROOM_H / 2, -Math.cos(a) * (ROOM_R - 0.02)), q, new THREE.Vector3(1, 1, 1));
    seamHalos.setMatrixAt(i, m);
  }
  group.add(seamHalos, seams);

  // the skirt: a line of light where wall meets floor, glowing up the wall
  const skirt = new THREE.Mesh(keep(new THREE.CylinderGeometry(ROOM_R - 0.02, ROOM_R - 0.02, 0.02, 96, 1, true)), keep(new THREE.MeshBasicMaterial({ color: r.accent, side: THREE.BackSide, toneMapped: false })));
  skirt.position.y = 0.06;
  group.add(skirt);
  const skirtGlow = new THREE.Mesh(keep(new THREE.CylinderGeometry(ROOM_R - 0.015, ROOM_R - 0.015, 0.45, 96, 1, true)), glowMat(r.accent, keep(fadeTexture(false)), dark ? 0.3 : 0.25, THREE.BackSide));
  skirtGlow.position.y = 0.06 + 0.225;
  group.add(skirtGlow);

  // --- floor and platform ---------------------------------------------
  const floor = new THREE.Mesh(keep(new THREE.CircleGeometry(ROOM_R, 96)), keep(new THREE.MeshBasicMaterial({ map: keep(floorTexture(r, dark)) })));
  floor.rotation.x = -Math.PI / 2;
  group.add(floor);

  const plat = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.85, 0.88, 0.03, 64)), keep(new THREE.MeshLambertMaterial({ color: r.platform })));
  plat.position.y = 0.015;
  group.add(plat);
  const platEdge = new THREE.Mesh(keep(new THREE.TorusGeometry(PLAT_R, 0.006, 6, 96)), keep(new THREE.MeshBasicMaterial({ color: r.accent, toneMapped: false })));
  platEdge.rotation.x = Math.PI / 2;
  platEdge.position.y = 0.03;
  group.add(platEdge);
  const platHaloSize = 2.6;
  const platHalo = new THREE.Mesh(keep(new THREE.PlaneGeometry(platHaloSize, platHaloSize)), glowMat(r.accent, keep(haloTexture(PLAT_R / (platHaloSize / 2), 0.12)), dark ? 0.5 : 0.35));
  platHalo.rotation.x = -Math.PI / 2;
  platHalo.position.y = 0.004;
  group.add(platHalo);

  const dashTex = keep(dashTexture(r.accent));
  dashTex.wrapS = THREE.RepeatWrapping;
  const dashes = new THREE.Mesh(
    keep(new THREE.RingGeometry(1.08, 1.11, 128, 1)),
    keep(new THREE.MeshBasicMaterial({ map: dashTex, transparent: true, depthWrite: false, toneMapped: false })),
  );
  // RingGeometry's uv is planar; use a polar remap so the dash texture runs around the ring
  const uv = dashes.geometry.attributes.uv as THREE.BufferAttribute;
  const pos = dashes.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const a = Math.atan2(pos.getY(i), pos.getX(i));
    uv.setXY(i, (a / (Math.PI * 2) + 1) % 1, Math.hypot(pos.getX(i), pos.getY(i)) > 1.095 ? 1 : 0);
  }
  uv.needsUpdate = true;
  dashes.rotation.x = -Math.PI / 2;
  dashes.position.y = 0.006;
  group.add(dashes);

  // --- motes of light, between the platform and the walls -------------
  const moteGeo = keep(new THREE.BufferGeometry());
  const mp = new Float32Array(MOTES * 3);
  // a fixed scatter (no Math.random: the hall looks the same every time)
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < MOTES; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 1.3 + Math.sqrt(rnd()) * (ROOM_R - 1.6);
    mp[i * 3] = Math.cos(a) * d;
    mp[i * 3 + 1] = 0.3 + rnd() * (ROOM_H - 0.7);
    mp[i * 3 + 2] = Math.sin(a) * d;
  }
  moteGeo.setAttribute("position", new THREE.BufferAttribute(mp, 3));
  const motes = new THREE.Points(
    moteGeo,
    keep(new THREE.PointsMaterial({ color: r.dust, map: keep(moteTexture()), size: 0.03, sizeAttenuation: true, transparent: true, opacity: dark ? 0.55 : 0.35, depthWrite: false, blending: glowBlend, toneMapped: false })),
  );
  group.add(motes);

  if (opts.passthrough) for (const c of group.children) if (!(c instanceof THREE.Light)) c.visible = false;

  // the hall is unlit, so dimming the lights would not dim it: its materials' colors instead
  const dimmable: { mat: THREE.MeshBasicMaterial | THREE.PointsMaterial; base: THREE.Color }[] = [];
  group.traverse((o) => {
    const mat = (o as THREE.Mesh).material;
    if (mat instanceof THREE.MeshBasicMaterial || mat instanceof THREE.PointsMaterial) {
      if (!dimmable.some((d) => d.mat === mat)) dimmable.push({ mat, base: mat.color.clone() });
    }
  });
  let dimmed = 1;

  const haloBase = dark ? 0.35 : 0.25;
  return {
    group,
    update(t) {
      dashes.rotation.z = t * 0.03;
      motes.rotation.y = t * 0.012;
      motes.position.y = Math.sin(t * 0.21) * 0.05;
      // the seams' halos breathe, slowly
      seamHaloMat.opacity = haloBase * (0.8 + 0.2 * Math.sin(t * 0.6));
    },
    dim(k) {
      const v = Math.max(0, Math.min(1, k));
      if (v === dimmed) return;
      dimmed = v;
      for (const d of dimmable) d.mat.color.copy(d.base).multiplyScalar(v);
    },
    dispose() {
      for (const d of disposables) d.dispose();
      seams.dispose();
      seamHalos.dispose();
    },
  };
}
