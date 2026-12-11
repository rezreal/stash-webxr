import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { avoidShift, type Box } from "../../src/play/avoid.ts";

const b = (left: number, top: number, w: number, h: number): Box => ({ left, top, right: left + w, bottom: top + h });

describe("keeping clear of stash's toasts", () => {
  const H = 800;
  it("stays put when nothing overlaps", () => {
    assert.equal(avoidShift(b(100, 16, 300, 50), [], H), 0);
    assert.equal(avoidShift(b(100, 16, 300, 50), [b(500, 10, 200, 60)], H), 0, "side by side is fine");
  });

  it("moves below a toast at the top, above one at the bottom", () => {
    assert.equal(avoidShift(b(100, 16, 300, 50), [b(200, 10, 300, 60)], H), 70 + 8 - 16);
    assert.equal(avoidShift(b(600, 730, 180, 50), [b(560, 700, 240, 90)], H), 700 - 8 - 780);
  });

  it("clears a stack of toasts", () => {
    const stack = [b(200, 10, 300, 60), b(200, 76, 300, 60)];
    const dy = avoidShift(b(100, 16, 300, 50), stack, H);
    assert.equal(16 + dy, 136 + 8);
  });

  it("ignores hidden (zero-size) toasts and stays on screen when it cannot clear them", () => {
    assert.equal(avoidShift(b(100, 16, 300, 50), [b(200, 10, 0, 0)], H), 0);
    const wall = [b(0, 0, 1000, 400), b(0, 400, 1000, 400)];
    const dy = avoidShift(b(100, 16, 300, 50), wall, H);
    assert.ok(16 + dy >= 0 && 66 + dy <= H);
  });
});
