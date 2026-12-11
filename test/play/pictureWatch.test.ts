import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BLACK_MS, GRACE_MS, PictureWatch, SYMPTOM_MS, nextFallback, type Fallback, type PictureSample } from "../../src/play/pictureWatch.ts";

/** runs `ms` of 30 fps samples from `t0`; `f(i)` shapes each one */
function run(w: PictureWatch, t0: number, ms: number, f: (i: number, now: number) => Partial<PictureSample>): number {
  let now = t0;
  for (let i = 0; now <= t0 + ms; i++, now = t0 + i * 33) {
    w.sample({ nowMs: now, found: true, playing: true, currentTime: now / 1000, readyState: 4, videoWidth: 1920, decodedFrames: Math.floor(now / 33), pixels: "content", ...f(i, now) });
  }
  return now;
}

describe("PictureWatch", () => {
  it("a playing video with frames is ok", () => {
    const w = new PictureWatch();
    run(w, 0, 4000, () => ({}));
    assert.equal(w.diagnosis, "ok");
    assert.ok(w.framesPerSec > 25 && w.framesPerSec < 35, String(w.framesPerSec));
  });

  it("time running with no frame size is audio-only (the codec)", () => {
    const w = new PictureWatch();
    run(w, 0, SYMPTOM_MS + 500, () => ({ videoWidth: 0, readyState: 1, decodedFrames: 0 }));
    assert.equal(w.diagnosis, "audio-only");
  });

  it("time running while decoded frames stand still is frames-stopped (page hidden)", () => {
    const w = new PictureWatch();
    run(w, 0, SYMPTOM_MS + 500, () => ({ decodedFrames: 12 }));
    assert.equal(w.diagnosis, "frames-stopped");
  });

  it("black pixels count only after BLACK_MS", () => {
    const w = new PictureWatch();
    run(w, 0, SYMPTOM_MS + 500, () => ({ pixels: "black" }));
    assert.equal(w.diagnosis, "ok");
    run(w, SYMPTOM_MS + 533, BLACK_MS, () => ({ pixels: "black" }));
    assert.equal(w.diagnosis, "black");
  });

  it("does not judge a paused or a not yet running video", () => {
    const w = new PictureWatch();
    run(w, 0, 4000, () => ({ playing: false, decodedFrames: 3 }));
    assert.equal(w.diagnosis, "paused");
    const w2 = new PictureWatch();
    run(w2, 0, SYMPTOM_MS - 200, () => ({ decodedFrames: 3 }));
    assert.equal(w2.diagnosis, "ok");
  });

  it("gives a fallback GRACE_MS after reset before judging again", () => {
    const w = new PictureWatch();
    const t = run(w, 0, SYMPTOM_MS + 500, () => ({ decodedFrames: 12 }));
    assert.equal(w.diagnosis, "frames-stopped");
    w.reset(t);
    run(w, t, GRACE_MS - 100, () => ({ decodedFrames: 12 }));
    assert.notEqual(w.diagnosis, "frames-stopped");
    run(w, t + GRACE_MS, SYMPTOM_MS, () => ({ decodedFrames: 12 }));
    assert.equal(w.diagnosis, "frames-stopped");
  });

  it("without a decoded-frame count it relies on the size and the pixels", () => {
    const w = new PictureWatch();
    run(w, 0, SYMPTOM_MS + 500, () => ({ decodedFrames: null }));
    assert.equal(w.diagnosis, "ok");
  });
});

describe("nextFallback", () => {
  const all = () => true;
  it("audio-only tries the transcode first, frames-stopped our own element, black the media layer", () => {
    assert.equal(nextFallback("audio-only", new Set(), all), "transcode");
    assert.equal(nextFallback("frames-stopped", new Set(), all), "mirror");
    assert.equal(nextFallback("black", new Set(), all), "media-layer");
  });

  it("frames-stopped climbs mirror -> media layer -> transcode", () => {
    const tried = new Set<Fallback>();
    const order: Fallback[] = [];
    for (let f = nextFallback("frames-stopped", tried, all); f; f = nextFallback("frames-stopped", tried, all)) {
      order.push(f);
      tried.add(f);
    }
    assert.deepEqual(order, ["mirror", "media-layer", "transcode"]);
  });

  it("the in-VR player has no mirror (it plays its own element already)", () => {
    assert.equal(nextFallback("frames-stopped", new Set(), (f) => f !== "mirror"), "media-layer");
  });

  it("skips what was tried or is unavailable, null when nothing is left", () => {
    const tried = new Set<Fallback>(["mirror", "media-layer"]);
    assert.equal(nextFallback("frames-stopped", tried, all), "transcode");
    assert.equal(nextFallback("frames-stopped", new Set<Fallback>(["mirror"]), (f) => f !== "media-layer"), "transcode");
    assert.equal(nextFallback("audio-only", new Set<Fallback>(["transcode", "media-layer"]), all), null);
  });

  it("healthy states need none", () => {
    for (const d of ["ok", "paused", "waiting"] as const) assert.equal(nextFallback(d, new Set(), all), null);
  });
});
