import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { gazeOnPicture, type GazePicture, type V3 } from "../../src/play/gaze.ts";
import { FLAT, SPHERE_R, fisheyeMesh, flatSize, screenSpec, zoomedSpec } from "../../src/play/projection.ts";
import { frameRect } from "../../src/play/focus.ts";

const O: V3 = { x: 0, y: 0, z: 0 };
const rad = (d: number) => (d * Math.PI) / 180;
/** yaw + = right, pitch + = up; forward -Z */
const dir = (yawDeg: number, pitchDeg = 0): V3 => ({ x: Math.sin(rad(yawDeg)) * Math.cos(rad(pitchDeg)), y: Math.sin(rad(pitchDeg)), z: -Math.cos(rad(yawDeg)) * Math.cos(rad(pitchDeg)) });
const near = (a: number, b: number, eps: number, what = "") => assert.ok(Math.abs(a - b) <= eps, `${what} ${a} vs ${b}`);
const pic = (projection: GazePicture["projection"], width: number, height: number, fov = 190): GazePicture => ({ projection, width, height, fov });

describe("gaze on a flat screen", () => {
  const flat = pic("flat", 1920, 1080);
  const { widthM, heightM } = flatSize(16 / 9);

  it("the screen's centre is the picture's centre", () => {
    const g = gazeOnPicture(O, { x: 0, y: FLAT.lift, z: -FLAT.dist }, flat);
    near(g.x, 960, 1e-6);
    near(g.y, 540, 1e-6);
    assert.equal(g.outsideDeg, 0);
  });

  it("a corner is the picture's corner", () => {
    const g = gazeOnPicture(O, { x: -widthM / 2 + 1e-9, y: FLAT.lift + heightM / 2 - 1e-9, z: -FLAT.dist }, flat);
    near(g.x, 0, 1e-3);
    near(g.y, 0, 1e-3);
  });

  it("side by side: px in the left eye's picture", () => {
    const g = gazeOnPicture(O, { x: widthM / 4, y: FLAT.lift, z: -FLAT.dist }, pic("flat-sbs", 3840, 1080));
    near(g.x, 1440, 1e-6);
    near(g.y, 540, 1e-6);
  });

  it("looking beside it: the nearest edge point and the angle to it", () => {
    // straight right, at eye height: the right edge at eye height is nearest
    const g = gazeOnPicture(O, dir(90), flat);
    near(g.x, 1920, 1e-6);
    near(g.y, ((FLAT.lift + heightM / 2) / heightM) * 1080, 0.5);
    near(g.outsideDeg, (Math.atan2(FLAT.dist, widthM / 2) * 180) / Math.PI, 0.01);
    // behind you: far outside, still clamped into the picture
    const back = gazeOnPicture(O, dir(180), flat);
    assert.ok(back.outsideDeg > 90 && back.x >= 0 && back.x <= 1920 && back.y >= 0 && back.y <= 1080);
  });

  it("zoomed in (the ray from closer): 40° right lands on the screen, unzoomed it misses", () => {
    assert.equal(gazeOnPicture(O, dir(20), flat).outsideDeg, 0, "20° is on the 3.2 m screen 3.4 m away");
    const far = gazeOnPicture(O, dir(40), flat);
    assert.ok(far.outsideDeg > 0, "40° misses the screen 3.4 m away");
    // zoom 2.4: the screen 1 m ahead; in the picture's frame the eyes sit 2.4 m nearer it
    const z = gazeOnPicture({ x: 0, y: 0, z: -2.4 }, dir(40), flat);
    assert.equal(z.outsideDeg, 0);
    near(z.x, ((Math.tan(rad(40)) + widthM / 2) / widthM) * 1920, 1e-6);
  });
});

describe("gaze on a 180° picture", () => {
  const p = pic("180-sbs", 5760, 2880); // each eye 2880 x 2880

  it("ahead is the centre; 45° right / up are a quarter in", () => {
    const g = gazeOnPicture(O, dir(0), p);
    near(g.x, 1440, 1e-6);
    near(g.y, 1440, 1e-6);
    near(gazeOnPicture(O, dir(45), p).x, 2160, 1e-6);
    near(gazeOnPicture(O, dir(0, 45), p).y, 720, 1e-6);
  });

  it("beside it: the edge and how far beyond", () => {
    const g = gazeOnPicture(O, dir(100, 10), p);
    near(g.x, 2880, 1e-6);
    // the nearest rim point (on the great circle z = 0) is a little higher than 10°
    const elev = Math.atan2(Math.sin(rad(10)), Math.sin(rad(100)) * Math.cos(rad(10)));
    near(g.y, 1440 - (elev / Math.PI) * 2880, 0.5);
    // the angle to that plane: asin of how far the ray points behind
    near(g.outsideDeg, (Math.asin(-Math.cos(rad(100)) * Math.cos(rad(10))) * 180) / Math.PI, 0.01);
    const left = gazeOnPicture(O, dir(-120), p);
    near(left.x, 0, 1e-6);
    near(left.outsideDeg, 30, 0.05);
  });

  it("zoomed in: the front comes closer, so 90° right is still on the picture", () => {
    near(gazeOnPicture(O, dir(95), p).outsideDeg, 5, 0.05);
    // zoom 9: in the sphere's frame the eyes are 9 m ahead of its centre
    const g = gazeOnPicture({ x: 0, y: 0, z: -9 }, dir(90), p);
    assert.equal(g.outsideDeg, 0);
    const hit = { x: Math.sqrt(SPHERE_R ** 2 - 81), z: -9 };
    const u = (Math.atan2(hit.z, hit.x) + Math.PI) / Math.PI;
    near(g.x, u * 2880, 1e-6);
    near(gazeOnPicture({ x: 0, y: 0, z: -9 }, dir(0), p).x, 1440, 1e-6, "ahead stays the centre");
  });
});

describe("gaze on a 360° picture", () => {
  it("never outside; ahead is the centre, behind the seam", () => {
    const p = pic("360-mono", 4096, 2048);
    const ahead = gazeOnPicture(O, dir(0), p);
    near(ahead.x, 2048, 1e-6);
    near(ahead.y, 1024, 1e-6);
    near(gazeOnPicture(O, dir(90), p).x, 3072, 1e-6);
    for (const yaw of [135, 180, -150]) assert.equal(gazeOnPicture(O, dir(yaw, 20), p).outsideDeg, 0);
    const back = gazeOnPicture(O, dir(179.9), p).x;
    assert.ok(back < 10 || back > 4086);
  });

  it("top / bottom: px in the left (top) eye's picture", () => {
    const g = gazeOnPicture(O, dir(0, -45), pic("360-tb", 4096, 4096));
    near(g.x, 2048, 1e-6);
    near(g.y, 1536, 1e-6);
  });
});

describe("gaze on a fisheye picture", () => {
  const p = pic("fisheye-sbs", 5760, 2880, 190);

  it("ahead is the lens's centre; angles out from it are equidistant", () => {
    const c = gazeOnPicture(O, dir(0), p);
    near(c.x, 1440, 1e-6);
    near(c.y, 1440, 1e-6);
    near(gazeOnPicture(O, dir(45), p).x, (0.5 + 45 / 190) * 2880, 1e-6);
    near(gazeOnPicture(O, dir(0, 45), p).y, (0.5 - 45 / 190) * 2880, 1e-6);
  });

  it("a 190° lens reaches 5° past your side; beyond: its rim", () => {
    assert.equal(gazeOnPicture(O, dir(94), p).outsideDeg, 0);
    const g = gazeOnPicture(O, dir(100), p);
    near(g.outsideDeg, 5, 0.05);
    near(g.x, 2880, 1e-3);
    near(g.y, 1440, 1e-3);
    near(gazeOnPicture(O, dir(180), p).outsideDeg, 85, 0.05);
    near(gazeOnPicture(O, dir(100), pic("fisheye-sbs", 5760, 2880, 220)).outsideDeg, 0, 0, "a 220° lens covers it");
  });

  it("zoomed in: the rim comes forward with the front", () => {
    const g = gazeOnPicture({ x: 0, y: 0, z: -6 }, dir(100), p);
    assert.equal(g.outsideDeg, 0);
  });
});

describe("gaze matches the meshes the player draws", () => {
  const check = (geo: { positions: ArrayLike<number>; uvs: ArrayLike<number> }, p: GazePicture, eye: { w: number; h: number }) => {
    const n = geo.positions.length / 3;
    let checked = 0;
    for (let k = 0; k < n; k += 7) {
      const v = { x: geo.positions[k * 3]!, y: geo.positions[k * 3 + 1]!, z: geo.positions[k * 3 + 2]! };
      const u = geo.uvs[k * 2]!;
      const vUp = geo.uvs[k * 2 + 1]!;
      // poles and seams: the direction there has more than one uv
      if (Math.abs(v.y) > SPHERE_R * 0.999 || u < 1e-3 || u > 1 - 1e-3 || Math.hypot(v.x, v.y) < 1e-6) continue;
      const g = gazeOnPicture(O, v, p);
      near(g.x, u * eye.w, 1e-3 * eye.w, `x at vertex ${k}`);
      near(g.y, (1 - vUp) * eye.h, 1e-3 * eye.h, `y at vertex ${k}`);
      checked++;
    }
    assert.ok(checked > 50);
  };
  const three = (g: THREE.BufferGeometry) => ({ positions: g.getAttribute("position").array, uvs: g.getAttribute("uv").array });

  it("180° (three's half sphere, mirrored like buildProjection)", () => {
    const g = new THREE.SphereGeometry(SPHERE_R, 64, 48, Math.PI, Math.PI);
    g.scale(-1, 1, 1);
    check(three(g), pic("180-mono", 4096, 2048), { w: 4096, h: 2048 });
  });

  it("360°", () => {
    const g = new THREE.SphereGeometry(SPHERE_R, 96, 48, Math.PI / 2, Math.PI * 2);
    g.scale(-1, 1, 1);
    check(three(g), pic("360-mono", 4096, 2048), { w: 4096, h: 2048 });
  });

  it("fisheye 190° and 220°", () => {
    for (const fov of [190, 220]) check(fisheyeMesh(fov, SPHERE_R), pic("fisheye-sbs", 5760, 2880, fov), { w: 2880, h: 2880 });
  });
});

describe("screen()'s stand-in plane", () => {
  it("shrinks with a zoomed sphere so it still spans ±45°", () => {
    const s = zoomedSpec("180-sbs", screenSpec("180-sbs", 5760, 2880), 6);
    near(s.centre.z, -SPHERE_R + 6, 1e-9);
    near(s.widthM / 2 / -s.centre.z, 1, 1e-9, "tan 45°");
    const f = zoomedSpec("flat", screenSpec("flat", 1920, 1080), 2);
    near(f.widthM, screenSpec("flat", 1920, 1080).widthM, 1e-9, "a flat screen keeps its size");
  });

  it("crops a fisheye's 90° by its lens, not as an equirect", () => {
    assert.equal(screenSpec("fisheye-sbs", 5760, 2880, 190).viewport.width, Math.round((2880 * 90) / 190));
    assert.equal(screenSpec("fisheye-sbs", 5760, 2880, 220).viewport.height, Math.round((2880 * 90) / 220));
    assert.equal(frameRect("fisheye-sbs", 5760, 2880, 220).width, Math.round((2880 * 90) / 220));
    assert.equal(screenSpec("180-sbs", 5760, 2880).viewport.width, 1440, "equirect unchanged");
  });
});
