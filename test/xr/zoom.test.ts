import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { zoomAxis } from "../../src/xr/stick.ts";
import { FLAT, SPHERE_R, clampZoom, zoomRange } from "../../src/play/projection.ts";
import { VIEW_FIELD, readSceneView, writeSceneView } from "../../src/play/sceneView.ts";
import { playerLayout, type PlayerView } from "../../src/vrui/playerLayout.ts";

describe("thumbstick zoom while a scene plays", () => {
  it("up brings closer, down pushes away; a dead zone; sideways is nothing", () => {
    assert.equal(zoomAxis([0, 0, 0, -1]), 1);
    assert.equal(zoomAxis([0, 0, 0, 1]), -1);
    assert.equal(zoomAxis([0, 0, 0, -0.15]), 0);
    assert.ok(Math.abs(zoomAxis([0, 0, 0, -0.6]) - 0.5) < 1e-9);
    assert.equal(zoomAxis([0, 0, 0.9, -0.5]), 0);
    assert.equal(zoomAxis([0, -1]), 1, "one axis pair");
  });

  it("stays in range: the screen no nearer than 0.8 m, a sphere's front no nearer than 3 m", () => {
    assert.deepEqual(zoomRange("flat"), [-6, FLAT.dist - 0.8]);
    assert.deepEqual(zoomRange("fisheye-sbs"), [-6, SPHERE_R - 3]);
    assert.equal(clampZoom("flat-sbs", 50), FLAT.dist - 0.8);
    assert.equal(clampZoom("180-sbs", -50), -6);
    assert.equal(clampZoom("180-sbs", NaN), 0);
  });

  it("is kept with the scene; 0 is not stored", () => {
    assert.deepEqual(readSceneView({ [VIEW_FIELD]: '{"zoom":2.5}' }), { zoom: 2.5 });
    assert.equal(writeSceneView({ zoom: 0 }), null);
    assert.equal(readSceneView({ [VIEW_FIELD]: '{"zoom":"near"}' }), null);
  });

  it("the console shows a zoom and resets it", () => {
    const v: PlayerView = { sceneId: "1", title: "x", markers: [], durationSec: 60, timeSec: 0, playing: true, buffering: false, error: null, volume: 1, muted: false, soundBlocked: false, projection: "180-sbs", auto: true };
    const btn = (zoom: number) => playerLayout({ ...v, zoom }).find((w) => w.kind === "button" && w.label.startsWith("Zoom"));
    assert.equal(btn(0), undefined);
    assert.equal(btn(0.02), undefined);
    const b = btn(2.46)! as { label: string; action: unknown };
    assert.equal(b.label, "Zoom +2.5 m · reset");
    assert.deepEqual(b.action, { type: "player", cmd: { cmd: "resetZoom" } });
    assert.equal((btn(-1) as { label: string }).label, "Zoom -1.0 m · reset");
  });
});
