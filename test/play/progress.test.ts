import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ProgressTracker, SAVE_MS, parsePrefs, type PlaybackSample } from "../../src/play/progress.ts";

function sink() {
  const calls: (["save", string, number, number] | ["play", string])[] = [];
  return {
    calls,
    saveActivity: async (id: string, resume: number, played: number) => void calls.push(["save", id, resume, Math.round(played * 10) / 10]),
    addPlay: async (id: string) => void calls.push(["play", id]),
  };
}

/** plays from `from` for `ms` in 100 ms steps */
function run(t: ProgressTracker, start: { now: number; time: number }, ms: number, durationSec = 600): PlaybackSample {
  let s: PlaybackSample = { nowMs: start.now, timeSec: start.time, durationSec, playing: true };
  for (let x = 0; x <= ms; x += 100) {
    s = { nowMs: start.now + x, timeSec: start.time + x / 1000, durationSec, playing: true };
    t.update(s);
  }
  return s;
}

describe("progress saving", () => {
  it("reads stash's UI config defensively", () => {
    assert.deepEqual(parsePrefs(null), { trackActivity: true, minimumPlayPercent: 0 });
    assert.deepEqual(parsePrefs({ trackActivity: false, minimumPlayPercent: 25 }), { trackActivity: false, minimumPlayPercent: 25 });
    assert.deepEqual(parsePrefs({ minimumPlayPercent: 400 }), { trackActivity: true, minimumPlayPercent: 100 });
  });

  it("counts a play at once with minimum 0, saves every 10 s with the time played", async () => {
    const k = sink();
    const t = new ProgressTracker("5", k);
    const end = run(t, { now: 1000, time: 30 }, SAVE_MS + 500);
    await t.flush({ ...end, playing: false });
    assert.deepEqual(k.calls[0], ["play", "5"]);
    assert.equal(k.calls.filter((c) => c[0] === "play").length, 1);
    const saves = k.calls.filter((c) => c[0] === "save");
    assert.equal(saves.length, 2);
    assert.deepEqual(saves[0], ["save", "5", 40, 10]);
    assert.deepEqual(saves[1], ["save", "5", 40.5, 0.5]);
  });

  it("counts the play only after the minimum percent was played", async () => {
    const k = sink();
    const t = new ProgressTracker("5", k, { trackActivity: true, minimumPlayPercent: 10 });
    const s = run(t, { now: 0, time: 0 }, 50_000, 600);
    assert.equal(k.calls.filter((c) => c[0] === "play").length, 0, "50 s of 600 is under 10 %");
    run(t, { now: s.nowMs + 100, time: s.timeSec }, 12_000, 600);
    await t.flush({ ...s, playing: false });
    assert.equal(k.calls.filter((c) => c[0] === "play").length, 1);
  });

  it("pauses and stalls are not play time; a paused seek still saves the new position", async () => {
    const k = sink();
    const t = new ProgressTracker("5", k);
    t.update({ nowMs: 0, timeSec: 0, durationSec: 600, playing: false });
    t.update({ nowMs: 60_000, timeSec: 0, durationSec: 600, playing: false });
    t.update({ nowMs: 70_000, timeSec: 0, durationSec: 600, playing: true }); // 10 s gap: a stall
    await t.flush({ nowMs: 70_100, timeSec: 200, durationSec: 600, playing: false });
    assert.deepEqual(k.calls.filter((c) => c[0] === "save"), [["save", "5", 200, 0]]);
    await t.flush({ nowMs: 70_200, timeSec: 200, durationSec: 600, playing: false });
    assert.equal(k.calls.filter((c) => c[0] === "save").length, 1, "nothing new: no second save");
  });

  it("the end saves resume 0 once, also when stopped there", async () => {
    const k = sink();
    const t = new ProgressTracker("5", k);
    const s = run(t, { now: 0, time: 595 }, 4000, 600);
    await t.flush({ ...s, timeSec: 600, playing: false });
    await t.flush({ ...s, nowMs: s.nowMs + 50, timeSec: 600, playing: false });
    const saves = k.calls.filter((c) => c[0] === "save");
    assert.equal(saves.length, 1);
    assert.equal(saves[0]![2], 0);
  });

  it("saves nothing with stash's track activity off", async () => {
    const k = sink();
    const t = new ProgressTracker("5", k, { trackActivity: false, minimumPlayPercent: 0 });
    const s = run(t, { now: 0, time: 0 }, 30_000);
    await t.flush({ ...s, playing: false });
    assert.deepEqual(k.calls, []);
  });

  it("a failing mutation is logged and does not stop later saves", async () => {
    const logged: unknown[] = [];
    let n = 0;
    const t = new ProgressTracker(
      "5",
      {
        saveActivity: async () => {
          if (n++ === 0) throw new Error("offline");
        },
        addPlay: async () => {},
      },
      undefined,
      (...a) => logged.push(a[0]),
    );
    const s = run(t, { now: 0, time: 0 }, SAVE_MS + 100);
    await t.flush({ ...s, timeSec: s.timeSec + 5, playing: false });
    assert.equal(n, 2);
    assert.deepEqual(logged, ["[webxr] sceneSaveActivity failed"]);
  });
});
