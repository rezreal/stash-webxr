import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { HandTestLog, buttonsText, eventLine, handTestLayout, pinchText, type HandSample } from "../../src/vrui/handTest.ts";
import { layout } from "../../src/vrui/layout.ts";
import { DEFAULT_QUERY } from "../../src/stash/scenes.ts";
import { DEFAULT_PERFORMER_QUERY } from "../../src/stash/performers.ts";
import { VrUi } from "../../src/vrui/controller.ts";
import { CANVAS_H, CANVAS_W, hitTest, type Widget } from "../../src/vrui/widgets.ts";
import { fakeSource } from "./fakes.ts";

const hand = (p: Partial<HandSample> = {}): HandSample => ({
  source: "left / tracked-pointer / hand / generic-hand",
  hand: true,
  jointsTracked: 25,
  jointsTotal: 25,
  pinchMm: 60,
  buttonsPressed: [],
  buttonCount: 1,
  aim: "nothing",
  ...p,
});
const texts = (ws: Widget[]) => ws.flatMap((w) => (w.kind === "text" ? [w.text] : []));

describe("hand test log", () => {
  it("counts selects and squeezes per slot and tracks held state", () => {
    const log = new HandTestLog(2, 12, 1000);
    log.event(0, "left", "selectstart", "console: Back", 1500);
    assert.equal(log.view().slots[0]!.selectHeld, true);
    log.event(0, "left", "selectend", "", 1600);
    log.event(0, "left", "select", "console: Back", 1600);
    log.event(1, "right", "squeezestart", "", 1700);
    const v = log.view();
    assert.deepEqual([v.slots[0]!.selectHeld, v.slots[0]!.selects, v.slots[0]!.side], [false, 1, "left"]);
    assert.deepEqual([v.slots[1]!.squeezeHeld, v.slots[1]!.squeezes, v.slots[1]!.side], [true, 0, "right"]);
    assert.deepEqual(v.events.map((e) => e.type), ["squeezestart", "select", "selectend", "selectstart"], "newest first");
    assert.equal(v.events[3]!.atMs, 500, "time since the log started");
  });

  it("keeps the newest events; disconnect releases held state; clear forgets counts", () => {
    const log = new HandTestLog(2, 3);
    for (let i = 0; i < 5; i++) log.event(0, "left", "select", "", i);
    assert.equal(log.view().events.length, 3);
    log.event(0, "left", "selectstart", "", 6);
    log.event(0, "left", "disconnected", "", 7);
    assert.equal(log.view().slots[0]!.selectHeld, false);
    log.clear(10);
    assert.deepEqual([log.view().events.length, log.view().slots[0]!.selects], [0, 0]);
    log.event(9, "?", "select", "", 0); // no such slot: ignored
  });

  it("a new sample reports a change only when something shown changes", () => {
    const log = new HandTestLog();
    assert.equal(log.sample(0, hand()), true);
    assert.equal(log.sample(0, hand({ pinchMm: 61 })), false, "pinch in 5 mm steps");
    assert.equal(log.sample(0, hand({ pinchMm: 40 })), true);
    assert.equal(log.sample(0, hand({ pinchMm: 40, buttonsPressed: [0] })), true);
    assert.equal(log.sample(5, hand()), false);
  });

  it("formats", () => {
    assert.equal(pinchText(null), "—");
    assert.equal(pinchText(12.4), "12 mm · PINCHED");
    assert.equal(pinchText(48), "48 mm · open");
    assert.equal(buttonsText(null, 0), "no gamepad");
    assert.equal(buttonsText([0, 4], 6), "6 buttons · pressed 0, 4");
    assert.equal(eventLine({ atMs: 1234, slot: 1, side: "right", type: "select", target: "cover: X" }), "   1.23 s   right #1   select   → cover: X");
  });
});

describe("hand test view", () => {
  it("shows each slot, flags a pinch the browser did not report, and lists events", () => {
    const log = new HandTestLog();
    log.sample(0, hand({ pinchMm: 10 }));
    log.event(0, "left", "connected", "", 0);
    const ws = handTestLayout(log.view(), 372, 2024);
    for (const w of ws) assert.ok(w.rect.x >= 0 && w.rect.y >= 0 && w.rect.x + w.rect.w <= CANVAS_W && w.rect.y + w.rect.h <= CANVAS_H, JSON.stringify(w));
    const t = texts(ws);
    assert.ok(t.includes("left (#0)"));
    assert.ok(t.includes("#1: not connected"));
    assert.ok(t.includes("10 mm · PINCHED"));
    assert.ok(t.includes("pinched, but no selectstart"));
    assert.ok(t.some((x) => x.includes("connected")));
    log.event(0, "left", "selectstart", "", 1);
    assert.ok(!texts(handTestLayout(log.view(), 372, 2024)).includes("pinched, but no selectstart"));
  });

  it("is reachable from the sidebar; Clear log and Back reach the app", () => {
    let cleared = 0;
    const log = new HandTestLog();
    const ui = new VrUi({
      source: fakeSource().source,
      perPage: 12,
      playInVr: () => true,
      onExit() {},
      onRecenter() {},
      infoRows: () => [],
      onChange() {},
      handTest: () => log.view(),
      onClearHandLog: () => cleared++,
    });
    const side = ui.widgets().find((w) => w.kind === "button" && w.label === "Hand test")!;
    const hit = hitTest(ui.widgets(), side.rect.x + 5, side.rect.y + 5) as Extract<Widget, { action: unknown }>;
    ui.act(hit.action);
    assert.equal(ui.state.view, "hands");
    assert.ok(texts(ui.widgets()).includes("Hand test"));
    const clear = ui.widgets().find((w) => w.kind === "button" && w.label === "Clear log") as Extract<Widget, { action: unknown }>;
    ui.act(clear.action);
    assert.equal(cleared, 1);
    ui.back();
    assert.equal(ui.state.view, "home");
  });

  it("the sidebar's bottom buttons do not overlap the top ones", () => {
    const st = {
      view: "home" as const,
      previous: "home" as const,
      browse: "scenes" as const,
      pq: { ...DEFAULT_PERFORMER_QUERY },
      performerList: { status: "idle" as const },
      performerNames: {},
      query: { ...DEFAULT_QUERY },
      draftQ: "",
      list: { status: "idle" as const },
      detail: { status: "idle" as const },
      tags: { status: "idle" as const },
      performers: { status: "idle" as const },
    };
    for (const passthrough of [null, true]) {
      const side = layout(st, { perPage: 12, infoRows: [], passthrough }).filter((w) => w.kind === "button" && w.rect.x < 372);
      for (let i = 0; i < side.length; i++)
        for (let j = i + 1; j < side.length; j++) {
          const a = side[i]!.rect, b = side[j]!.rect;
          assert.ok(a.y + a.h <= b.y || b.y + b.h <= a.y, `${JSON.stringify(a)} / ${JSON.stringify(b)}`);
        }
      assert.ok(side.every((w) => w.rect.y + w.rect.h <= CANVAS_H));
      assert.equal(side.some((w) => w.kind === "button" && w.label === "Passthrough"), passthrough !== null);
    }
  });
});
