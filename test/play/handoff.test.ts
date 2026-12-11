import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { handOff, isSceneVideo, scenePath, type HandoffEnv, type PlayerLike, type VideoLike } from "../../src/play/handoff.ts";

function env(p: { video?: () => VideoLike | null; player?: PlayerLike | null } = {}) {
  let t = 0;
  const log: string[] = [];
  let fallback: (() => Promise<void>) | null = null;
  const e: HandoffEnv = {
    navigate: (path) => void log.push(`nav ${path}`),
    endSession: async () => void log.push("end"),
    findVideo: p.video ?? (() => null),
    findPlayer: () => p.player ?? null,
    showPlayButton: (go) => {
      log.push("fallback");
      fallback = go;
    },
    sleep: async (ms) => void (t += ms),
    now: () => t,
  };
  return { e, log, fallback: () => fallback };
}

function video(id: string, extra: Partial<VideoLike> = {}) {
  const calls: string[] = [];
  const v: VideoLike = {
    currentSrc: `https://h/scene/${id}/stream.mp4?resolution=ORIGINAL`,
    readyState: 4,
    currentTime: 0,
    requestFullscreen: async () => void calls.push("fs"),
    play: async () => void calls.push("play"),
    ...extra,
  };
  return { v, calls };
}

describe("hand-off to stash's player", () => {
  it("scene paths use stash's autoplay and t parameters", () => {
    assert.equal(scenePath("12", 0), "/scenes/12?autoplay=true");
    assert.equal(scenePath("12", 125.9), "/scenes/12?autoplay=true&t=125");
    assert.ok(isSceneVideo({ currentTime: 0, src: "/scene/12/stream" }, "12"));
    assert.ok(!isSceneVideo({ currentTime: 0, src: "/scene/123/stream" }, "12"));
  });

  it("navigates, ends the session, waits for this scene's video, fullscreens it and plays", async () => {
    const old = video("1");
    const fresh = video("7");
    let n = 0;
    const { e, log } = env({ video: () => (++n < 4 ? old.v : fresh.v) });
    assert.equal(await handOff(e, "7", 0, "video"), "fullscreen");
    assert.deepEqual(log, ["nav /scenes/7?autoplay=true", "end"]);
    assert.deepEqual(fresh.calls, ["fs", "play"]);
    assert.deepEqual(old.calls, []);
  });

  it("player mode fullscreens through video.js and plays through it", async () => {
    const { v, calls } = video("7");
    const pc: string[] = [];
    const player: PlayerLike = { requestFullscreen: async () => void pc.push("fs"), play: async () => void pc.push("play"), currentTime: () => 0 };
    const { e } = env({ video: () => v, player });
    await handOff(e, "7", 0, "player");
    assert.deepEqual(pc, ["fs", "play"]);
    assert.deepEqual(calls, []);
  });

  it("offers a button when fullscreen is refused; the button retries", async () => {
    let refuse = true;
    const { v, calls } = video("7", {
      requestFullscreen: async () => {
        if (refuse) throw new Error("NotAllowedError");
        calls.push("fs");
      },
    });
    const h = env({ video: () => v });
    assert.equal(await handOff(h.e, "7", 0, "video"), "fallback");
    assert.ok(h.log.includes("fallback"));
    refuse = false;
    await h.fallback()!();
    assert.deepEqual(calls, ["fs", "play"]);
  });

  it("a refused play() does not undo fullscreen", async () => {
    const { v, calls } = video("7", { play: async () => Promise.reject(new Error("gesture")) });
    const { e } = env({ video: () => v });
    assert.equal(await handOff(e, "7", 0, "video"), "fullscreen");
    assert.deepEqual(calls, ["fs"]);
  });

  it("seeks through video.js when stash ignored ?t=", async () => {
    let seekedTo = -1;
    const { v } = video("7");
    const player: PlayerLike = { currentTime: (t?: number) => (t === undefined ? 0 : (seekedTo = t)), play: async () => undefined };
    const { e } = env({ video: () => v, player });
    await handOff(e, "7", 300, "none");
    assert.equal(seekedTo, 300);
  });

  it("gives up when no player appears", async () => {
    const { e } = env();
    assert.equal(await handOff(e, "7", 0, "video"), "no-player");
  });
});
