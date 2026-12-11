import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ATLAS_COLS, ATLAS_ROWS, BAYS, CARD_H, CARD_W, SHELF_R, allSlots, bayArc, capacity, cellUv, coverCrop, onCircle, slot } from "../../src/room/shelfLayout.ts";

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

describe("library room shelves", () => {
  it("has 88 library, 12 continue and 12 recent slots, each with its own atlas cell", () => {
    assert.deepEqual([capacity("library"), capacity("continue"), capacity("recent")], [88, 12, 12]);
    const cells = allSlots().map((s) => s.cell);
    assert.equal(new Set(cells).size, cells.length);
    assert.ok(Math.max(...cells) < ATLAS_COLS * ATLAS_ROWS);
  });

  it("cards never overlap (neither in a bay nor across bays, wherever the angles wrap)", () => {
    const s = allSlots();
    for (let i = 0; i < s.length; i++)
      for (let j = i + 1; j < s.length; j++) {
        const a = s[i]!, b = s[j]!;
        const apart = Math.abs(wrap(a.yaw - b.yaw)) * SHELF_R >= CARD_W - 1e-9 || Math.abs(a.dy - b.dy) >= CARD_H;
        assert.ok(apart, `${a.bay}#${a.index} overlaps ${b.bay}#${b.index}`);
      }
  });

  it("continue is in front, recent to the right, library starts left of the front and fills columns top-down", () => {
    assert.ok(Math.abs(bayArc("continue").centre) < 1e-9);
    assert.ok(bayArc("recent").centre < -0.9);
    assert.ok(bayArc("library").min > bayArc("continue").max, "library starts left of continue");
    const [a, b, c] = [slot("library", 0), slot("library", 1), slot("library", 4)];
    assert.equal(a.yaw, b.yaw);
    assert.ok(a.dy > b.dy, "top row first");
    assert.ok(c.yaw > a.yaw, "next column further left");
    // the library's last column must stay clear of the recent bay, around the back
    assert.ok(wrap(bayArc("library").max) < bayArc("recent").min || wrap(bayArc("library").max) > bayArc("recent").max);
    for (const b of BAYS) assert.ok(b.rows.every((dy) => Math.abs(dy) < 0.7), "rows within comfortable reach of the eyes");
  });

  it("positions face the viewer on the circle", () => {
    const p = onCircle(Math.PI / 2, 3);
    assert.ok(Math.abs(p.x + 3) < 1e-9 && Math.abs(p.z) < 1e-9, "yaw 90° = to the left (-X)");
  });

  it("atlas cells: inset uv inside the texture, v up", () => {
    const u0 = cellUv(0);
    assert.ok(u0.v + u0.h <= 1 && u0.v > 0.9);
    const last = cellUv(111);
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
