import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, parseSettings } from "../src/settings.ts";

describe("settings", () => {
  it("defaults when nothing is saved", () => {
    assert.deepEqual(parseSettings(undefined), DEFAULT_SETTINGS);
    assert.deepEqual(parseSettings({}), DEFAULT_SETTINGS);
  });
  it("parses, falling back to defaults", () => {
    assert.deepEqual(parseSettings({ player: "handoff", fullscreen: "player", spiralVr: "sbs" }), DEFAULT_SETTINGS, "the hand-off's old settings are ignored");
    assert.equal(parseSettings({ videoDebug: true }).videoDebug, true);
    assert.equal(parseSettings({ videoDebug: "true" }).videoDebug, true);
    assert.equal(parseSettings({ videoDebug: 1 }).videoDebug, false);
    assert.equal(parseSettings({ colors: " Clinical " }).colors, "clinical");
    assert.equal(parseSettings({ colors: "bogus" }).colors, "theme");
  });
});
