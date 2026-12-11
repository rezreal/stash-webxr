import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ATLAS_COLS, ATLAS_ROWS, BAYS, CARD_H, CARD_W, SHELF_R, allSlots, bayArc, capacity, cellUv, centredShift, coverCrop, onCircle, slot } from "../../src/room/shelfLayout.ts";

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

describe("library room shelves", () => {
  it("has one page of 72 slots, each with its own atlas cell", () => {
    assert.equal(capacity("library"), 72);
    const cells = allSlots().map((s) => s.cell);
    assert.equal(new Set(cells).size, cells.length);
    assert.ok(Math.max(...cells) < ATLAS_COLS * ATLAS_ROWS);
  });

  it("cards never overlap", () => {
    const s = allSlots();
    for (let i = 0; i < s.length; i++)
      for (let j = i + 1; j < s.length; j++) {
        const a = s[i]!, b = s[j]!;
        const apart = Math.abs(wrap(a.yaw - b.yaw)) * SHELF_R >= CARD_W - 1e-9 || Math.abs(a.dy - b.dy) >= CARD_H;
        assert.ok(apart, `#${a.index} overlaps #${b.index}`);
      }
  });

  it("the wall is centred in front, reads left to right, row by row", () => {
    assert.ok(Math.abs(bayArc("library").centre) < 1e-9);
    assert.ok(bayArc("library").max < 1.4, "no further than ~80° to a side");
    const [a, b, c] = [slot("library", 0), slot("library", 1), slot("library", 18)];
    assert.equal(a.dy, b.dy);
    assert.ok(b.yaw < a.yaw, "next cover further right");
    assert.equal(c.yaw, a.yaw);
    assert.ok(c.dy < a.dy, "second row below");
    for (const b of BAYS) assert.ok(b.rows.every((dy) => Math.abs(dy) < 0.7), "rows within comfortable reach of the eyes");
  });

  it("centres a short list on the wall", () => {
    assert.equal(centredShift(18, 72), 0);
    assert.equal(centredShift(18, 9), 4, "9 covers: 4 empty slots left, 5 right");
    assert.equal(centredShift(18, 18), 0);
    assert.equal(centredShift(18, 30), 0, "more than a row: rows fill from the left");
  });

  it("positions face the viewer on the circle", () => {
    const p = onCircle(Math.PI / 2, 3);
    assert.ok(Math.abs(p.x + 3) < 1e-9 && Math.abs(p.z) < 1e-9, "yaw 90° = to the left (-X)");
  });

  it("atlas cells: inset uv inside the texture, v up", () => {
    const u0 = cellUv(0);
    assert.ok(u0.v + u0.h <= 1 && u0.v > 0.9);
    const last = cellUv(71);
    assert.ok(last.u >= 0 && last.u + last.w <= 1 && last.v >= 0);
  });

  it("crops screenshots to 16:9, the left eye of side-by-side frames", () => {
    assert.deepEqual(coverCrop(1920, 1080), { sx: 0, sy: 0, sw: 1920, sh: 1080 });
    assert.deepEqual(coverCrop(4000, 2000), { sx: 0, sy: (2000 - 1125) / 2, sw: 2000, sh: 1125 }, "2:1 SBS 180: left eye");
    const portrait = coverCrop(1080, 1920);
    assert.equal(portrait.sw, 1080);
    assert.ok(Math.abs(portrait.sh - 607.5) < 1e-9);
  });
});
