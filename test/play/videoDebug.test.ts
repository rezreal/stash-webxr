import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PROBLEM_MS, VideoStats, problemOf, srcOriginOf, type VideoProbe } from "../../src/play/videoDebug.ts";

const probe = (p: Partial<VideoProbe> = {}): VideoProbe => ({
  mode: "focus",
  requested: true,
  found: true,
  readyState: 4,
  networkState: 1,
  currentTime: 10,
  paused: false,
  ended: false,
  muted: false,
  videoWidth: 1920,
  videoHeight: 1080,
  errorCode: 0,
  srcOrigin: "same-origin",
  crossOriginAttr: null,
  connected: true,
  cssBox: "1280x720",
  uploads: 0,
  screenVisible: true,
  projection: "flat",
  docVisibility: "visible",
  sessionVisibility: "visible",
  blendMode: "opaque",
  frameError: null,
  diagnosis: "picture ok",
  diagnosisBad: false,
  fallback: "none",
  decodedFps: 30,
  pixels: "content",
  media: "off",
  mirror: null,
  ...p,
});

describe("problemOf", () => {
  it("names the most basic problem first", () => {
    assert.equal(problemOf(probe({ requested: false, found: false }), true, 30, 1000), "no focusVideo() request yet");
    assert.equal(problemOf(probe({ found: false }), true, 30, 1000), "video() returned no element");
    assert.match(problemOf(probe({ errorCode: 3 }), true, 30, 1000)!, /DECODE/);
    assert.match(problemOf(probe({ readyState: 1 }), true, 30, 1000)!, /readyState < 2/);
    assert.match(problemOf(probe({ frameError: "boom" }), true, 30, 1000)!, /frame loop/);
    assert.match(problemOf(probe({ diagnosis: "AUDIO ONLY: x", diagnosisBad: true }), true, 30, 1000)!, /AUDIO ONLY/);
  });

  it("playing: time must move and frames must be uploaded", () => {
    assert.equal(problemOf(probe(), true, 30, 1000), null);
    assert.match(problemOf(probe(), false, 30, 1000)!, /does not move/);
    assert.match(problemOf(probe(), true, 0, 1000)!, /no texture uploads/);
    // too short a window to judge uploads
    assert.equal(problemOf(probe(), true, 0, 200), null);
  });

  it("paused is fine, as long as there is a frame", () => {
    assert.equal(problemOf(probe({ paused: true }), false, 0, 1000), null);
  });
});

describe("VideoStats", () => {
  it("counts texture uploads per second and sees time advance", () => {
    const s = new VideoStats();
    for (let i = 0; i <= 60; i++) s.sample(probe({ currentTime: 10 + i / 60, uploads: Math.floor(i / 2) }), i * (1000 / 60));
    assert.ok(Math.abs(s.uploadRate - 30) < 1.5, String(s.uploadRate));
    assert.equal(s.timeAdvancing, true);
    assert.equal(s.persistentProblem(1000), null);
  });

  it("reports a problem only once it has lasted PROBLEM_MS", () => {
    const s = new VideoStats();
    s.sample(probe({ readyState: 0 }), 0);
    assert.equal(s.persistentProblem(PROBLEM_MS - 1), null);
    s.sample(probe({ readyState: 0 }), PROBLEM_MS);
    assert.match(s.persistentProblem(PROBLEM_MS)!, /readyState/);
    s.sample(probe({ readyState: 4, paused: true }), PROBLEM_MS + 10);
    assert.equal(s.persistentProblem(PROBLEM_MS * 3), null);
  });

  it("time standing still while playing is seen after half a second", () => {
    const s = new VideoStats();
    s.sample(probe({ currentTime: 5 }), 0);
    s.sample(probe({ currentTime: 5.1 }), 100);
    assert.equal(s.timeAdvancing, true);
    s.sample(probe({ currentTime: 5.1 }), 700);
    assert.equal(s.timeAdvancing, false);
  });

  it("lines flag what is missing", () => {
    const s = new VideoStats();
    const p = probe({ found: false, requested: true, screenVisible: false });
    s.sample(p, 0);
    const text = s.lines(p, 0).join("\n");
    assert.match(text, /NOT FOUND/);
    assert.match(text, /HIDDEN/);
    assert.match(text, /PROBLEM: video\(\) returned no element/);
    assert.match(text, /fallback: none · media layer off/);
  });
});

describe("srcOriginOf", () => {
  it("compares the media src with the page", () => {
    assert.equal(srcOriginOf("", "https://stash.local"), "none");
    assert.equal(srcOriginOf("/scene/1/stream", "https://stash.local"), "same-origin");
    assert.equal(srcOriginOf("https://stash.local/scene/1/stream", "https://stash.local"), "same-origin");
    assert.equal(srcOriginOf("http://stash.local:9999/scene/1/stream", "https://stash.local"), "cross-origin");
    assert.equal(srcOriginOf("blob:https://stash.local/abc", "https://stash.local"), "blob");
  });
});
