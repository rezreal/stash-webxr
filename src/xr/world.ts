// The library hall: futuristic and a bit clinical. A round white room
// (radius ROOM_R) with matte pale walls, thin cyan light seams, a ring light
// under a closed ceiling, a pale floor with faint rings, and a low round
// platform you stand on, its edge lit, with a slowly turning dashed ring.
// Soft even light (hemisphere + one directional), Lambert materials: cheap
// on a standalone headset's GPU, no shadows.
//
// Rig-local: the group sits at floor height; the viewer stands at its origin.
// In passthrough (AR) only the lights stay: the real room is the hall.
import * as THREE from "three";

export const ROOM_R = 4.2;
const ROOM_H = 3.4;
const ACCENT = "#22c3e6";

export interface World {
  group: THREE.Group;
  update(timeSec: number): void;
  dispose(): void;
}

function ringsTexture(): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#e4e9ec";
  ctx.fillRect(0, 0, size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,0.7)");
  g.addColorStop(1, "rgba(200,210,216,0.5)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "rgba(34, 195, 230, 0.16)";
  ctx.lineWidth = 2;
  for (let r = 80; r < size / 2; r += 60) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function dashTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 8;
  const ctx = c.getContext("2d")!;
  for (let x = 0; x < 1024; x += 32) {
    ctx.fillStyle = x % 128 === 0 ? ACCENT : "rgba(34,195,230,0.45)";
    ctx.fillRect(x, 0, 18, 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createWorld(opts: { passthrough?: boolean } = {}): World {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(d: T): T => (disposables.push(d), d);

  group.add(new THREE.HemisphereLight("#ffffff", "#c9d3da", 2.8));
  const sun = new THREE.DirectionalLight("#ffffff", 1.2);
  sun.position.set(1, 3, 2);
  group.add(sun);

  const wallMat = keep(new THREE.MeshLambertMaterial({ color: "#eef2f5", side: THREE.BackSide }));
  const wall = new THREE.Mesh(keep(new THREE.CylinderGeometry(ROOM_R, ROOM_R, ROOM_H, 96, 1, true)), wallMat);
  wall.position.y = ROOM_H / 2;
  group.add(wall);

  const ceilMat = keep(new THREE.MeshLambertMaterial({ color: "#f7f9fa", side: THREE.DoubleSide }));
  const ceil = new THREE.Mesh(keep(new THREE.CircleGeometry(ROOM_R, 96)), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = ROOM_H;
  group.add(ceil);

  const glow = keep(new THREE.MeshBasicMaterial({ color: "#e9fbff" }));
  const ringLight = new THREE.Mesh(keep(new THREE.TorusGeometry(2.3, 0.03, 12, 128)), glow);
  ringLight.rotation.x = Math.PI / 2;
  ringLight.position.y = ROOM_H - 0.12;
  group.add(ringLight);

  // thin vertical light seams in the wall
  const seamMat = keep(new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.55 }));
  const seamGeo = keep(new THREE.PlaneGeometry(0.012, ROOM_H - 0.5));
  const seams = new THREE.InstancedMesh(seamGeo, seamMat, 16);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = ROOM_R - 0.01;
    m.compose(
      new THREE.Vector3(-Math.sin(a) * r, ROOM_H / 2, -Math.cos(a) * r),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, 0)),
      new THREE.Vector3(1, 1, 1),
    );
    seams.setMatrixAt(i, m);
  }
  group.add(seams);

  // a light line where wall meets floor
  const skirt = new THREE.Mesh(keep(new THREE.CylinderGeometry(ROOM_R - 0.02, ROOM_R - 0.02, 0.02, 96, 1, true)), keep(new THREE.MeshBasicMaterial({ color: ACCENT, side: THREE.BackSide })));
  skirt.position.y = 0.06;
  group.add(skirt);

  const floorTex = keep(ringsTexture());
  const floor = new THREE.Mesh(keep(new THREE.CircleGeometry(ROOM_R, 96)), keep(new THREE.MeshLambertMaterial({ map: floorTex })));
  floor.rotation.x = -Math.PI / 2;
  group.add(floor);

  // the platform you stand on
  const platMat = keep(new THREE.MeshLambertMaterial({ color: "#fbfcfd" }));
  const plat = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.85, 0.88, 0.03, 64)), platMat);
  plat.position.y = 0.015;
  group.add(plat);
  const platEdge = new THREE.Mesh(keep(new THREE.TorusGeometry(0.865, 0.006, 6, 96)), keep(new THREE.MeshBasicMaterial({ color: ACCENT })));
  platEdge.rotation.x = Math.PI / 2;
  platEdge.position.y = 0.03;
  group.add(platEdge);

  const dashTex = keep(dashTexture());
  dashTex.wrapS = THREE.RepeatWrapping;
  const dashes = new THREE.Mesh(
    keep(new THREE.RingGeometry(1.08, 1.11, 128, 1)),
    keep(new THREE.MeshBasicMaterial({ map: dashTex, transparent: true, depthWrite: false })),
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
  dashes.position.y = 0.005;
  group.add(dashes);

  if (opts.passthrough) for (const c of group.children) if (!(c instanceof THREE.Light)) c.visible = false;

  return {
    group,
    update(t) {
      dashes.rotation.z = t * 0.03;
    },
    dispose() {
      for (const d of disposables) d.dispose();
      seams.dispose();
    },
  };
}
