import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DIRECT_MIN_SEEK_MS, MIRROR_MIN_RESTART_MS, directMirrorStep, mirrorStep, pickTranscode, transcodeUrl } from "../../src/play/transcode.ts";

const direct = "https://stash/scene/7/stream";
const streams = [
  { url: direct, mime: "video/mp4", label: "Direct stream" },
  { url: "https://stash/scene/7/stream.webm?resolution=ORIGINAL", mime: "video/webm", label: "WEBM Original" },
  { url: "https://stash/scene/7/stream.mp4?resolution=ORIGINAL", mime: "video/mp4", label: "MP4 Original" },
  { url: "https://stash/scene/7/stream.mp4?resolution=STANDARD", mime: "video/mp4", label: "MP4 Standard (480p)" },
];

describe("pickTranscode", () => {
  it("prefers an MP4 Standard transcode, never the direct stream", () => {
    assert.equal(pickTranscode(streams, direct)!.label, "MP4 Standard (480p)");
    assert.equal(pickTranscode(streams.slice(0, 3), direct)!.label, "MP4 Original");
  });
  it("falls back to WebM, then nothing", () => {
    assert.equal(pickTranscode(streams.slice(0, 2), direct)!.label, "WEBM Original");
    assert.equal(pickTranscode(streams.slice(0, 1), direct), null);
    assert.equal(pickTranscode([], direct), null);
  });
});

describe("transcodeUrl", () => {
  it("sets start= in whole seconds, keeping the other parameters", () => {
    assert.equal(transcodeUrl("https://stash/s.mp4?resolution=STANDARD", 61.8), "https://stash/s.mp4?resolution=STANDARD&start=61");
    assert.equal(transcodeUrl("https://stash/s.mp4?start=5&resolution=STANDARD", 10), "https://stash/s.mp4?resolution=STANDARD&start=10");
    assert.equal(transcodeUrl("https://stash/s.mp4", 3), "https://stash/s.mp4?start=3");
  });
  it("drops start at 0 and a media fragment", () => {
    assert.equal(transcodeUrl("https://stash/s.mp4?start=9#t=9", 0), "https://stash/s.mp4");
  });
});

describe("mirrorStep", () => {
  const base = { pageTime: 100, pagePaused: false, mirrorTime: 0, mirrorPaused: false, offset: 100, sinceRestartMs: 10000, started: true };
  it("starts at the page's time", () => {
    assert.deepEqual(mirrorStep({ ...base, started: false }), { kind: "restart", startSec: 100 });
  });
  it("restarts after a seek on the page, but not too often", () => {
    assert.deepEqual(mirrorStep({ ...base, pageTime: 300 }), { kind: "restart", startSec: 300 });
    assert.deepEqual(mirrorStep({ ...base, pageTime: 300, sinceRestartMs: MIRROR_MIN_RESTART_MS - 1 }), { kind: "none" });
  });
  it("follows play and pause within the drift", () => {
    assert.deepEqual(mirrorStep({ ...base, pagePaused: true, mirrorTime: 1 }), { kind: "pause" });
    assert.deepEqual(mirrorStep({ ...base, mirrorPaused: true, mirrorTime: 1 }), { kind: "play" });
    assert.deepEqual(mirrorStep({ ...base, pageTime: 101.5, mirrorTime: 1 }), { kind: "none" });
  });
});

describe("directMirrorStep", () => {
  const base = { pageTime: 50, pagePaused: false, mirrorTime: 50, mirrorPaused: false, sinceSeekMs: 5000 };
  it("seeks to the page's time when it drifts, not more than once a second", () => {
    assert.deepEqual(directMirrorStep({ ...base, mirrorTime: 49 }), { kind: "seek", sec: 50 });
    assert.deepEqual(directMirrorStep({ ...base, mirrorTime: 49, sinceSeekMs: DIRECT_MIN_SEEK_MS - 1 }), { kind: "none" });
    assert.deepEqual(directMirrorStep({ ...base, mirrorTime: 49.8 }), { kind: "none" });
  });
  it("holds the exact frame of a paused page", () => {
    assert.deepEqual(directMirrorStep({ ...base, pagePaused: true, mirrorPaused: true, mirrorTime: 49.8 }), { kind: "seek", sec: 50 });
    assert.deepEqual(directMirrorStep({ ...base, pagePaused: true, mirrorPaused: true, mirrorTime: 49.98 }), { kind: "none" });
  });
  it("follows play and pause", () => {
    assert.deepEqual(directMirrorStep({ ...base, pagePaused: true }), { kind: "pause" });
    assert.deepEqual(directMirrorStep({ ...base, mirrorPaused: true }), { kind: "play" });
  });
});
