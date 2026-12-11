import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { playRoute, spiralInstalled } from "../../src/play/route.ts";
import { DEFAULT_SETTINGS } from "../../src/settings.ts";

const video = { width: 1920, height: 1080 };
const audio = { width: 0, height: 0 };

describe("where Play goes", () => {
  it("in VR by default, the hand-off when the setting says so", () => {
    assert.equal(playRoute(DEFAULT_SETTINGS, video, false), "vr");
    assert.equal(playRoute({ ...DEFAULT_SETTINGS, player: "handoff" }, video, false), "handoff");
  });
  it("audio-only scenes hand off to Spiral Visualizer when it is installed and wanted", () => {
    assert.equal(playRoute(DEFAULT_SETTINGS, audio, true), "handoff");
    assert.equal(playRoute(DEFAULT_SETTINGS, { width: null, height: null }, true), "handoff");
    assert.equal(playRoute(DEFAULT_SETTINGS, audio, false), "vr");
    assert.equal(playRoute({ ...DEFAULT_SETTINGS, spiralVr: "off" }, audio, true), "vr");
    assert.equal(playRoute(DEFAULT_SETTINGS, video, true), "vr");
  });
  it("detects Spiral Visualizer 0.4+", () => {
    assert.equal(spiralInstalled({}), false);
    assert.equal(spiralInstalled({ stashSpiralViz: { version: 1, startVr() {} } }), false);
    assert.equal(spiralInstalled({ stashSpiralViz: { version: 2, startVr() {} } }), true);
    assert.equal(spiralInstalled(null), false);
  });
});
