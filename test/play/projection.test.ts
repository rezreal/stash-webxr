import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PROJECTIONS,
  eyeFrame,
  eyeUv,
  flatSize,
  guessProjection,
  loadOverride,
  nextProjection,
  saveOverride,
  screenSpec,
  FLAT,
  SPHERE_R,
  fisheyeMesh,
  guessFov,
  isFisheye,
  nextFov,
  shapeOf,
  type ProjectionHints,
} from "../../src/play/projection.ts";

const h = (p: Partial<ProjectionHints>): ProjectionHints => ({ width: 1920, height: 1080, names: [], tags: [], ...p });

function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}

describe("projection guess", () => {
  it("ordinary 16:9 scenes are flat 2D, cinemascope too", () => {
    assert.equal(guessProjection(h({})), "flat");
    assert.equal(guessProjection(h({ width: 2560, height: 1072, names: ["Movie 2019 1080p.mp4"] })), "flat");
    assert.equal(guessProjection(h({ width: null, height: null })), "flat");
  });
  it("2:1 frames are 180° side by side; much wider frames are flat SBS (like the covers' crop)", () => {
    assert.equal(guessProjection(h({ width: 5760, height: 2880 })), "180-sbs");
    assert.equal(guessProjection(h({ width: 3840, height: 1080 })), "flat-sbs");
  });
  it("file names decide: 180 / 360, LR / TB / mono", () => {
    assert.equal(guessProjection(h({ width: 3840, height: 2160, names: ["scene_LR_180.mp4"] })), "180-sbs");
    assert.equal(guessProjection(h({ names: ["clip 180x180 3dh.mp4"] })), "180-sbs");
    assert.equal(guessProjection(h({ names: ["clip_vr180_mono.mp4"] })), "180-mono");
    assert.equal(guessProjection(h({ names: ["clip_fisheye190.mp4"] })), "fisheye-sbs", "fisheye files get their own projection now");
    assert.equal(guessProjection(h({ width: 5760, height: 2880, names: ["tour_360_mono.mp4"] })), "360-mono");
    assert.equal(guessProjection(h({ width: 4096, height: 4096, names: ["tour_360.mp4"] })), "360-tb");
    assert.equal(guessProjection(h({ width: 3840, height: 2160, names: ["tour 360° TB.mp4"] })), "360-tb");
    assert.equal(guessProjection(h({ names: ["film.3D.SBS.mkv"] })), "flat-sbs");
  });
  it("tags decide too", () => {
    assert.equal(guessProjection(h({ tags: ["360°"] , width: 3840, height: 1920 })), "360-mono");
    assert.equal(guessProjection(h({ tags: ["VR"] })), "180-sbs");
    assert.equal(guessProjection(h({ tags: ["Virtual Reality"], width: 4000, height: 4000 })), "360-tb");
    assert.equal(guessProjection(h({ tags: ["SBS"] })), "flat-sbs");
  });
  it("numbers inside other numbers are not projections", () => {
    assert.equal(guessProjection(h({ names: ["2018-01-01 1800 3600.mp4"] })), "flat");
  });
});

describe("projection override", () => {
  it("cycles through every projection", () => {
    let p = PROJECTIONS[0]!;
    const seen = new Set([p]);
    for (let i = 0; i < PROJECTIONS.length - 1; i++) seen.add((p = nextProjection(p)));
    assert.equal(seen.size, PROJECTIONS.length);
    assert.equal(nextProjection(p), PROJECTIONS[0]);
  });
  it("is kept per scene; choosing the guess clears it; junk is ignored", () => {
    const s = memStorage();
    assert.equal(loadOverride(s, "7"), null);
    saveOverride(s, "7", "360-mono", "flat");
    assert.equal(loadOverride(s, "7"), "360-mono");
    assert.equal(loadOverride(s, "8"), null);
    saveOverride(s, "7", "flat", "flat");
    assert.equal(loadOverride(s, "7"), null);
    s.setItem("stash-webxr:projection:9", "bogus");
    assert.equal(loadOverride(s, "9"), null);
    assert.equal(loadOverride(undefined, "9"), null);
  });
});

describe("player geometry", () => {
  it("one eye's frame", () => {
    assert.deepEqual(eyeFrame("flat", 1920, 1080), { width: 1920, height: 1080 });
    assert.deepEqual(eyeFrame("180-sbs", 5760, 2880), { width: 2880, height: 2880 });
    assert.deepEqual(eyeFrame("360-tb", 4096, 4096), { width: 4096, height: 2048 });
  });
  it("eye halves: SBS left|right, top/bottom with the left eye on top", () => {
    assert.deepEqual(eyeUv("180-sbs", "left"), { u0: 0, du: 0.5, v0: 0, dv: 1 });
    assert.deepEqual(eyeUv("180-sbs", "right"), { u0: 0.5, du: 0.5, v0: 0, dv: 1 });
    assert.deepEqual(eyeUv("360-tb", "left"), { u0: 0, du: 1, v0: 0.5, dv: 0.5 });
    assert.deepEqual(eyeUv("360-tb", "right"), { u0: 0, du: 1, v0: 0, dv: 0.5 });
    assert.deepEqual(eyeUv("flat", "mono"), { u0: 0, du: 1, v0: 0, dv: 1 });
  });
  it("the flat screen keeps the aspect inside its maximum size", () => {
    const wide = flatSize(16 / 9);
    assert.equal(wide.widthM, FLAT.maxW);
    assert.ok(Math.abs(wide.heightM - FLAT.maxW / (16 / 9)) < 1e-9);
    const tall = flatSize(1);
    assert.equal(tall.heightM, FLAT.maxH);
    assert.equal(tall.widthM, FLAT.maxH);
    assert.deepEqual(flatSize(NaN), flatSize(16 / 9));
  });
  it("screen(): the flat screen itself, viewport = one eye's picture", () => {
    const s = screenSpec("flat-sbs", 3840, 1080);
    assert.deepEqual(s.viewport, { width: 1920, height: 1080 });
    assert.deepEqual(s.centre, { y: FLAT.lift, z: -FLAT.dist });
    assert.equal(s.widthM, FLAT.maxW);
  });
  it("screen() on a sphere: the ±45° plane ahead, viewport = that part of one eye", () => {
    const s = screenSpec("180-sbs", 5760, 2880);
    assert.deepEqual(s.centre, { y: 0, z: -SPHERE_R });
    assert.equal(s.widthM, 2 * SPHERE_R);
    assert.deepEqual(s.viewport, { width: 1440, height: 1440 });
    assert.deepEqual(screenSpec("360-mono", 7680, 3840).viewport, { width: 1920, height: 1920 });
  });
});

describe("fisheye", () => {
  it("is guessed from the names VR studios use, with its lens", () => {
    const g = (name: string) => [guessProjection(h({ width: 5760, height: 2880, names: [name] })), guessFov({ names: [name], tags: [] })];
    assert.deepEqual(g("Scene_8K_FISHEYE190_alpha.mp4"), ["fisheye-sbs", 190]);
    assert.deepEqual(g("Scene_MKX200.mp4"), ["fisheye-sbs", 200]);
    assert.deepEqual(g("Scene_VRCA220_LR.mp4"), ["fisheye-sbs", 220]);
    assert.deepEqual(g("Scene_RF52.mp4"), ["fisheye-sbs", 190]);
    assert.deepEqual(g("Scene_FISHEYE.mp4"), ["fisheye-sbs", 180]);
    assert.equal(guessFov({ names: ["plain.mp4"], tags: [] }), 190);
    assert.equal(guessProjection(h({ width: 5760, height: 2880, names: ["Scene_180_LR.mp4"] })), "180-sbs");
  });

  it("is a 180° shape for screen() and the room, and the lens cycles", () => {
    assert.equal(shapeOf("fisheye-sbs"), "180");
    assert.equal(isFisheye("fisheye-sbs"), true);
    assert.equal(isFisheye("180-sbs"), false);
    assert.deepEqual([nextFov(180), nextFov(190), nextFov(200), nextFov(220), nextFov(195)], [190, 200, 220, 180, 200]);
  });

  it("the mesh: straight ahead is the circle's centre, the rim is the lens's edge, faces point inwards", () => {
    const m = fisheyeMesh(190, 10, 8, 16);
    // vertex 0: theta 0 -> (0, 0, -10), uv centre
    assert.deepEqual([m.positions[0], m.positions[1], m.positions[2]].map((x) => Math.round(x! * 1e6) / 1e6), [0, 0, -10]);
    assert.deepEqual([m.uvs[0], m.uvs[1]], [0.5, 0.5]);
    const cols = 17;
    for (let j = 0; j <= 16; j++) {
      const k = 8 * cols + j;
      const du = m.uvs[k * 2]! - 0.5, dv = m.uvs[k * 2 + 1]! - 0.5;
      assert.ok(Math.abs(Math.hypot(du, dv) - 0.5) < 1e-6, "the last ring is on the circle");
      // 95° from ahead: slightly behind the eyes
      assert.ok(m.positions[k * 3 + 2]! > 0);
    }
    // right of the circle (u > 0.5, v = 0.5) is to the viewer's right (+X)
    const right = 4 * cols;
    assert.ok(m.uvs[right * 2]! > 0.5 && m.positions[right * 3]! > 0);
    const quarter = 4 * cols + 4; // phi 90°: up
    assert.ok(m.uvs[quarter * 2 + 1]! > 0.5 && m.positions[quarter * 3 + 1]! > 0);
    const P = (i: number) => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
    let faces = 0;
    for (let t = 0; t < m.indices.length; t += 3) {
      const [a, b, c] = [P(m.indices[t]!), P(m.indices[t + 1]!), P(m.indices[t + 2]!)];
      const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!], v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
      const nrm = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      if (Math.hypot(nrm[0]!, nrm[1]!, nrm[2]!) < 1e-9) continue; // the centre's degenerate ones
      const cen = [(a[0]! + b[0]! + c[0]!) / 3, (a[1]! + b[1]! + c[1]!) / 3, (a[2]! + b[2]! + c[2]!) / 3];
      assert.ok(nrm[0]! * cen[0]! + nrm[1]! * cen[1]! + nrm[2]! * cen[2]! < 0, "faces the centre");
      faces++;
    }
    assert.ok(faces > 8 * 16);
  });
});
