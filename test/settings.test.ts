import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, parseSettings } from "../src/settings.ts";

describe("settings", () => {
  it("defaults when nothing is saved", () => {
    assert.deepEqual(parseSettings(undefined), DEFAULT_SETTINGS);
    assert.deepEqual(parseSettings({}), DEFAULT_SETTINGS);
  });
  it("parses, falling back to defaults", () => {
    assert.deepEqual(parseSettings({ fullscreen: " Player " }), { player: "vr", fullscreen: "player", spiralVr: "sbs180", videoDebug: false, colors: "theme" });
    assert.deepEqual(parseSettings({ fullscreen: "none", spiralVr: " SBS " }), { player: "vr", fullscreen: "none", spiralVr: "sbs", videoDebug: false, colors: "theme" });
    assert.deepEqual(parseSettings({ fullscreen: "bogus", spiralVr: 3 }), DEFAULT_SETTINGS);
    assert.equal(parseSettings({ spiralVr: "off" }).spiralVr, "off");
    assert.equal(parseSettings({ player: " HandOff " }).player, "handoff");
    assert.equal(parseSettings({ player: "hand-off" }).player, "handoff");
    assert.equal(parseSettings({ player: "bogus" }).player, "vr");
    assert.equal(parseSettings({ videoDebug: true }).videoDebug, true);
    assert.equal(parseSettings({ videoDebug: "true" }).videoDebug, true);
    assert.equal(parseSettings({ videoDebug: 1 }).videoDebug, false);
    assert.equal(parseSettings({ colors: " Clinical " }).colors, "clinical");
    assert.equal(parseSettings({ colors: "bogus" }).colors, "theme");
  });
});
