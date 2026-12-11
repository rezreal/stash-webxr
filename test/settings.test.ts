import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, parseSettings } from "../src/settings.ts";

describe("settings", () => {
  it("defaults when nothing is saved", () => {
    assert.deepEqual(parseSettings(undefined), DEFAULT_SETTINGS);
    assert.deepEqual(parseSettings({}), DEFAULT_SETTINGS);
  });
  it("parses and clamps", () => {
    assert.deepEqual(parseSettings({ fullscreen: " Player ", panelDistance: "9", perPage: 16 }), { fullscreen: "player", panelDistance: 5, perPage: 16, spiralVr: "sbs" });
    assert.deepEqual(parseSettings({ fullscreen: "none", panelDistance: 0.2, perPage: "8", spiralVr: "SBS180" }), { fullscreen: "none", panelDistance: 1.2, perPage: 8, spiralVr: "sbs180" });
    assert.deepEqual(parseSettings({ fullscreen: "bogus", panelDistance: "x", perPage: 13 }), DEFAULT_SETTINGS);
  });
});
