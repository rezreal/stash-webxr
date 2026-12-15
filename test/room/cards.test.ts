import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PORTRAIT_FOCUS_Y, performerCard, sameCard, sceneCard } from "../../src/room/cards.ts";
import { coverCrop } from "../../src/room/shelfLayout.ts";
import { performer, summary } from "../vrui/fakes.ts";

describe("shelf cards", () => {
  it("a scene: its cover, preview, duration and stars", () => {
    const c = sceneCard(summary(4, { durationSec: 754, rating100: 80 }));
    assert.deepEqual([c.kind, c.id, c.title, c.image, c.preview, c.focusY], ["scene", "4", "Scene 4", "/scene/4/screenshot", "/scene/4/preview", 0.5]);
    assert.equal(c.meta, "12:34  ★★★★☆");
  });

  it("a performer: portrait cut near the top, scene count, a heart for favourites", () => {
    const c = performerCard(performer(3, { name: "Ann", sceneCount: 1, favorite: true, disambiguation: "UK" }));
    assert.equal(c.kind, "performer");
    assert.equal(c.title, "♥ Ann (UK)");
    assert.equal(c.meta, "1 scene");
    assert.equal(c.preview, null);
    assert.equal(c.focusY, PORTRAIT_FOCUS_Y);
    assert.equal(performerCard(performer(4, { sceneCount: 12, favorite: false })).meta, "12 scenes");
  });

  it("sameCard: a scene and a performer with the same id differ", () => {
    assert.ok(sameCard(sceneCard(summary(1)), sceneCard(summary(1))));
    assert.ok(!sameCard(sceneCard(summary(1)), performerCard(performer(1))));
    assert.ok(sameCard(null, null));
    assert.ok(!sameCard(null, sceneCard(summary(1))));
  });

  it("a portrait's 16:9 cut centres on its focus, inside the image", () => {
    const top = coverCrop(800, 1200, PORTRAIT_FOCUS_Y);
    assert.equal(top.sw, 800);
    assert.equal(top.sh, 450);
    assert.equal(top.sy, 1200 * PORTRAIT_FOCUS_Y - 225);
    assert.equal(coverCrop(800, 1200, 0).sy, 0, "clamped at the top");
    assert.equal(coverCrop(800, 1200, 1).sy, 750, "clamped at the bottom");
    assert.equal(coverCrop(800, 1200).sy, 375, "centred by default");
  });
});
