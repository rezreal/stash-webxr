import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { HUD_GAP, SIDE_HUD, SPHERE_HUD, frameRect, hudPlaces, hudPx, sideHudPlaces } from "../../src/play/focus.ts";
import { FLAT, screenSpec, type Projection } from "../../src/play/projection.ts";

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

describe("frameRect", () => {
  it("flat: the whole frame; SBS: the left half", () => {
    assert.deepEqual(frameRect("flat", 1920, 1080), { x: 0, y: 0, width: 1920, height: 1080 });
    assert.deepEqual(frameRect("flat-sbs", 3840, 1080), { x: 0, y: 0, width: 1920, height: 1080 });
  });

  it("180°: the 90° x 90° crop in the middle of the left eye", () => {
    // 5760x2880 SBS: left eye 2880x2880 spans 180° x 180°, the crop 1440x1440 around its centre
    assert.deepEqual(frameRect("180-sbs", 5760, 2880), { x: 720, y: 720, width: 1440, height: 1440 });
    assert.deepEqual(frameRect("180-mono", 4096, 2048), { x: 1024, y: 512, width: 2048, height: 1024 });
  });

  it("360°: a quarter of the width, half the height, centred; top/bottom uses the top half", () => {
    assert.deepEqual(frameRect("360-mono", 4096, 2048), { x: 1536, y: 512, width: 1024, height: 1024 });
    // 4096x4096 TB: top eye 4096x2048 (y 0..2048), crop 1024x1024 at its centre
    assert.deepEqual(frameRect("360-tb", 4096, 4096), { x: 1536, y: 512, width: 1024, height: 1024 });
  });

  it("its size is screen()'s viewport for every projection", () => {
    for (const p of ["flat", "flat-sbs", "180-sbs", "180-mono", "360-mono", "360-tb"] as Projection[]) {
      const r = frameRect(p, 3840, 1920);
      assert.deepEqual({ width: r.width, height: r.height }, screenSpec(p, 3840, 1920).viewport, p);
    }
  });

  it("falls back to 1920x1080 before the video knows its size", () => {
    assert.deepEqual(frameRect("flat", 0, 0), { x: 0, y: 0, width: 1920, height: 1080 });
  });
});

describe("hudPlaces", () => {
  it("one HUD: centred under the flat screen, its top a gap below the screen's lower edge, facing the eyes", () => {
    const s = screenSpec("flat", 1920, 1080);
    const [p] = hudPlaces("flat", 1920, 1080, [{ widthM: 1.6, canvasW: 1600, canvasH: 400 }]);
    assert.ok(p);
    near(p.widthM, 1.6);
    near(p.heightM, 0.4);
    const top = s.centre.y - s.heightM / 2 - HUD_GAP;
    // the top edge: centre + half height along the tilted up vector (0, cos, -sin)
    near(p.y + (p.heightM / 2) * Math.cos(p.tilt), top);
    near(p.z - (p.heightM / 2) * Math.sin(p.tilt), -FLAT.dist);
    // below the eyes, so the top leans away and the normal points up toward them
    assert.ok(p.tilt > 0 && p.tilt < Math.PI / 4);
    near(p.tilt, Math.atan2(-(top - p.heightM / 2), FLAT.dist));
  });

  it("stacks further HUDs below the first", () => {
    const [a, b] = hudPlaces("flat", 1920, 1080, [
      { widthM: 1.6, canvasW: 800, canvasH: 200 },
      { widthM: 1.0, canvasW: 500, canvasH: 250 },
    ]);
    assert.ok(a && b);
    const aBottom = a.y - (a.heightM / 2) * Math.cos(a.tilt);
    const bTop = b.y + (b.heightM / 2) * Math.cos(b.tilt);
    near(aBottom - bTop, HUD_GAP);
    near(b.heightM, 0.5);
  });

  it("on a sphere hangs at a fixed spot ahead and below the eyes", () => {
    const [p] = hudPlaces("180-sbs", 5760, 2880, [{ widthM: 1.6, canvasW: 1600, canvasH: 400 }]);
    assert.ok(p);
    near(p.y + (p.heightM / 2) * Math.cos(p.tilt), SPHERE_HUD.top);
    near(p.z - (p.heightM / 2) * Math.sin(p.tilt), -SPHERE_HUD.dist);
  });

  it("an empty canvas still gets a quad", () => {
    const [p] = hudPlaces("flat", 1920, 1080, [{ widthM: 2, canvasW: 0, canvasH: 0 }]);
    assert.ok(p && p.heightM > 0);
  });
});

describe("sideHudPlaces", () => {
  // the console: 1.2 m wide, 1.05 m ahead (placement.ts)
  const consoleHalfAngle = Math.atan2(0.6, 1.05);

  it("stands to the right of the console, turned to face the eyes, as large to the eye as under a flat screen", () => {
    const [p] = sideHudPlaces([{ widthM: 1.6, canvasW: 1600, canvasH: 400 }]);
    assert.ok(p);
    const k = SIDE_HUD.dist / FLAT.dist;
    near(p.widthM, 1.6 * k);
    near(p.heightM, 0.4 * k);
    // to the right (+x), ahead (-z), turned right (negative yaw)
    assert.ok(p.x > 0 && p.z < 0);
    near(p.yaw, -SIDE_HUD.azimuth);
    near(Math.atan2(p.x, -p.z), SIDE_HUD.azimuth);
    // its left edge is right of the console's right edge, seen from the eyes
    const leftEdge = SIDE_HUD.azimuth - Math.atan2(p.widthM / 2, Math.hypot(p.x, p.z));
    assert.ok(leftEdge > consoleHalfAngle, `${leftEdge} <= ${consoleHalfAngle}`);
    // top edge at SIDE_HUD.top, below the eyes, leaning back toward them
    near(p.y + (p.heightM / 2) * Math.cos(p.tilt), SIDE_HUD.top);
    assert.ok(p.tilt > 0 && p.tilt < Math.PI / 4);
  });

  it("stacks further HUDs below the first, oldest on top", () => {
    const k = SIDE_HUD.dist / FLAT.dist;
    const [a, b] = sideHudPlaces([
      { widthM: 1.6, canvasW: 800, canvasH: 200 },
      { widthM: 1.0, canvasW: 500, canvasH: 250 },
    ]);
    assert.ok(a && b);
    const aBottom = a.y - (a.heightM / 2) * Math.cos(a.tilt);
    const bTop = b.y + (b.heightM / 2) * Math.cos(b.tilt);
    near(aBottom - bTop, HUD_GAP * k);
    near(b.yaw, a.yaw);
  });

  it("focus mode's places stay under the screen, not turned", () => {
    const [p] = hudPlaces("flat", 1920, 1080, [{ widthM: 1.6, canvasW: 1600, canvasH: 400 }]);
    assert.ok(p);
    assert.equal(p.x, 0);
    assert.equal(p.yaw, 0);
  });
});

describe("hudPx", () => {
  it("maps uv (v up) to canvas px (top-left origin)", () => {
    assert.deepEqual(hudPx(0, 1, 800, 200), { x: 0, y: 0 });
    assert.deepEqual(hudPx(0.5, 0.5, 800, 200), { x: 400, y: 100 });
    assert.deepEqual(hudPx(0.25, 0.75, 800, 200), { x: 200, y: 50 });
  });

  it("keeps the far edges inside the canvas and refuses points off the quad", () => {
    assert.deepEqual(hudPx(1, 0, 800, 200), { x: 799, y: 199 });
    assert.equal(hudPx(-0.01, 0.5, 800, 200), null);
    assert.equal(hudPx(0.5, 1.2, 800, 200), null);
    assert.equal(hudPx(Number.NaN, 0.5, 800, 200), null);
  });
});
