import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_QUERY } from "../../src/stash/scenes.ts";
import { KEY_ROWS, X0, X1, gridRects, layout, type UiState } from "../../src/vrui/layout.ts";
import { CANVAS_H, CANVAS_W, hitTest, uvToCanvas, type Rect, type Widget } from "../../src/vrui/widgets.ts";
import { detail, summary } from "./fakes.ts";

function state(p: Partial<UiState> = {}): UiState {
  return {
    view: "browse",
    previous: "browse",
    query: { ...DEFAULT_QUERY },
    draftQ: "",
    list: { status: "ready", value: { count: 30, scenes: Array.from({ length: 12 }, (_, i) => summary(i + 1)) } },
    detail: { status: "idle" },
    tags: { status: "ready", value: [{ id: "t1", name: "Beach", count: 1 }] },
    performers: { status: "ready", value: [{ id: "p1", name: "Ann", count: 1 }] },
    ...p,
  };
}

const opts = { perPage: 12, infoRows: [] };
const centre = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2] as const;
const inside = (r: Rect) => r.x >= 0 && r.y >= 0 && r.x + r.w <= CANVAS_W && r.y + r.h <= CANVAS_H;
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const actionable = (ws: Widget[]) => ws.filter((w) => "action" in w);
const labels = (ws: Widget[]) => ws.flatMap((w) => (w.kind === "button" ? [w.label] : []));

function assertSane(ws: Widget[]) {
  const acts = actionable(ws);
  for (const w of ws) assert.ok(inside(w.rect), `${w.kind} ${JSON.stringify(w.rect)} off the canvas`);
  for (let i = 0; i < acts.length; i++)
    for (let j = i + 1; j < acts.length; j++) assert.ok(!overlap(acts[i]!.rect, acts[j]!.rect), `overlap ${JSON.stringify(acts[i])} / ${JSON.stringify(acts[j])}`);
}

describe("panel geometry", () => {
  it("maps texture coordinates to canvas pixels (v up -> y down)", () => {
    assert.deepEqual(uvToCanvas(0, 1), { x: 0, y: 0 });
    assert.deepEqual(uvToCanvas(0.5, 0.5), { x: CANVAS_W / 2, y: CANVAS_H / 2 });
    assert.equal(uvToCanvas(1.1, 0.5), undefined);
  });

  for (const perPage of [8, 12, 16]) {
    it(`grid of ${perPage} fits the content area without overlap`, () => {
      const rects = gridRects(perPage);
      assert.equal(rects.length, perPage);
      for (const r of rects) assert.ok(r.x >= X0 && r.x + r.w <= X1 + 0.001 && r.y >= 140 && r.y + r.h <= 1041);
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) assert.ok(!overlap(rects[i]!, rects[j]!));
    });
  }
});

describe("views", () => {
  it("browse: a tile per scene opening it, paging, sort; hit test finds them", () => {
    const ws = layout(state(), opts);
    assertSane(ws);
    const tiles = ws.filter((w) => w.kind === "tile");
    assert.equal(tiles.length, 12);
    const [x, y] = centre(tiles[4]!.rect);
    assert.deepEqual((hitTest(ws, x, y) as { action: unknown }).action, { type: "open", sceneId: "5" });
    const prev = ws.find((w) => w.kind === "button" && w.label.includes("Previous"));
    assert.equal(prev?.kind === "button" && prev.disabled, true, "page 1 has no previous");
    assert.equal(hitTest(ws, ...centre(prev!.rect)), undefined, "disabled buttons are not hit");
    assert.ok(labels(ws).includes("Sort: Date"));
    assert.ok(ws.some((w) => w.kind === "text" && w.text === "Page 1 of 3"));
  });

  it("browse: loading, error and empty states", () => {
    assert.ok(layout(state({ list: { status: "loading" } }), opts).some((w) => w.kind === "text" && w.text === "Loading…"));
    const err = layout(state({ list: { status: "error", error: "HTTP 500" } }), opts);
    assert.ok(labels(err).includes("Retry"));
    const empty = layout(state({ query: { ...DEFAULT_QUERY, shelf: "continue" }, list: { status: "ready", value: { count: 0, scenes: [] } } }), opts);
    assert.ok(empty.some((w) => w.kind === "text" && w.text === "Nothing half-watched."));
    assert.ok(!labels(empty).some((l) => l.startsWith("Sort")), "shelves have their own order");
  });

  it("browse: the summary line names active filters", () => {
    const ws = layout(state({ query: { ...DEFAULT_QUERY, q: "sun", tagIds: ["t1"], performerIds: ["p1"], minRating: 80 } }), opts);
    assert.ok(ws.some((w) => w.kind === "text" && w.text === "“sun” · Ann · #Beach · ★4+"));
    assert.ok(labels(ws).includes("Filters (3)"));
    assert.ok(labels(ws).includes("Search: sun"));
  });

  it("detail: play, resume and markers start where they should", () => {
    const markers = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, title: `M${i}`, seconds: 60 * (i + 1), tag: "" }));
    const ws = layout(state({ view: "detail", detail: { status: "ready", value: detail(7, { resumeSec: 125, markers }) } }), opts);
    assertSane(ws);
    const plays = actionable(ws).map((w) => (w as { action: { type: string; startSec?: number } }).action).filter((a) => a.type === "play");
    assert.deepEqual(plays.slice(0, 2).map((a) => a.startSec), [0, 125]);
    assert.equal(plays.length, 2 + 9, "at most 9 markers");
    assert.ok(labels(ws).includes("▶ Resume 2:05"));
    assert.ok(ws.some((w) => w.kind === "text" && w.text.startsWith("Markers (first 9 of 12)")));
  });

  it("filters and search lay out without overlaps", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, name: `Tag ${i}`, count: 1 }));
    const f = layout(state({ view: "filters", tags: { status: "ready", value: many }, performers: { status: "ready", value: many } }), opts);
    assertSane(f);
    assert.equal(f.filter((w) => w.kind === "chip").length, 6 + 24 + 24);
    const s = layout(state({ view: "search", draftQ: "abc" }), opts);
    assertSane(s);
    assert.equal(actionable(s).filter((w) => (w as { action: { type: string } }).action.type === "key").length, KEY_ROWS.join("").length + 4);
    assert.ok(s.some((w) => w.kind === "field" && w.text === "abc"));
  });

  it("info shows the rows", () => {
    const ws = layout(state({ view: "info" }), { perPage: 12, infoRows: [{ label: "Frame rate", value: "90 Hz" }] });
    assert.ok(ws.some((w) => w.kind === "text" && w.text === "90 Hz"));
  });
});
