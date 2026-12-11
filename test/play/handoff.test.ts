import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { handOff, isSceneVideo, scenePath, type HandoffEnv, type PlayerLike, type SpiralLike, type VideoLike } from "../../src/play/handoff.ts";

function env(p: { video?: () => VideoLike | null; player?: PlayerLike | null; spiral?: () => SpiralLike | null } = {}) {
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
    spiral: p.spiral,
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
    assert.equal(await handOff(e, "7", 0, { mode: "video", spiralStereo: "sbs" }), "fullscreen");
    assert.deepEqual(log, ["nav /scenes/7?autoplay=true", "end"]);
    assert.deepEqual(fresh.calls, ["fs", "play"]);
    assert.deepEqual(old.calls, []);
  });

  it("player mode fullscreens through video.js and plays through it", async () => {
    const { v, calls } = video("7");
    const pc: string[] = [];
    const player: PlayerLike = { requestFullscreen: async () => void pc.push("fs"), play: async () => void pc.push("play"), currentTime: () => 0 };
    const { e } = env({ video: () => v, player });
    await handOff(e, "7", 0, { mode: "player", spiralStereo: "sbs" });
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
    assert.equal(await handOff(h.e, "7", 0, { mode: "video", spiralStereo: "sbs" }), "fallback");
    assert.ok(h.log.includes("fallback"));
    refuse = false;
    await h.fallback()!();
    assert.deepEqual(calls, ["fs", "play"]);
  });

  it("a refused play() does not undo fullscreen", async () => {
    const { v, calls } = video("7", { play: async () => Promise.reject(new Error("gesture")) });
    const { e } = env({ video: () => v });
    assert.equal(await handOff(e, "7", 0, { mode: "video", spiralStereo: "sbs" }), "fullscreen");
    assert.deepEqual(calls, ["fs"]);
  });

  it("seeks through video.js when stash ignored ?t=", async () => {
    let seekedTo = -1;
    const { v } = video("7");
    const player: PlayerLike = { currentTime: (t?: number) => (t === undefined ? 0 : (seekedTo = t)), play: async () => undefined };
    const { e } = env({ video: () => v, player });
    await handOff(e, "7", 300, { mode: "none", spiralStereo: "sbs" });
    assert.equal(seekedTo, 300);
  });

  it("gives up when no player appears", async () => {
    const { e } = env();
    assert.equal(await handOff(e, "7", 0, { mode: "video", spiralStereo: "sbs" }), "no-player");
  });

  describe("Spiral Visualizer", () => {
    function spiral(o: { active?: boolean; vrAfter?: number; accept?: boolean; sceneId?: string | null; version?: number } = {}) {
      const calls: unknown[] = [];
      let started = 0;
      let polls = 0;
      const sp: SpiralLike = {
        version: o.version ?? 2,
        status: () => {
          if (started) polls++;
          return { active: o.active ?? true, sceneId: o.sceneId === undefined ? "7" : o.sceneId, vr: !!started && polls > (o.vrAfter ?? 0) };
        },
        startVr: (opts) => {
          calls.push(opts);
          if (o.accept === false) return false;
          started++;
          return true;
        },
      };
      return { sp, calls };
    }

    it("plays the scene and asks the spiral for its VR video instead of fullscreening the video", async () => {
      const { v, calls } = video("7");
      const s = spiral({ vrAfter: 2 });
      const { e } = env({ video: () => v, spiral: () => s.sp });
      assert.equal(await handOff(e, "7", 0, { mode: "video", spiralStereo: "sbs180" }), "spiral");
      assert.deepEqual(s.calls, [{ stereo: "sbs180" }]);
      assert.deepEqual(calls, ["play"], "no fullscreen of the bare video");
    });

    it("falls back to the fullscreen setting when the spiral is not showing, declines, is too old or is off", async () => {
      for (const [sp, stereo] of [
        [spiral({ active: false }).sp, "sbs"],
        [spiral({ accept: false }).sp, "sbs"],
        [spiral({ version: 1 }).sp, "sbs"],
        [spiral({ sceneId: "1" }).sp, "sbs"],
        [spiral().sp, "off"],
        [null, "sbs"],
      ] as const) {
        const { v, calls } = video("7");
        const { e } = env({ video: () => v, spiral: () => sp });
        assert.equal(await handOff(e, "7", 0, { mode: "video", spiralStereo: stereo }), "fullscreen");
        assert.ok(calls.includes("fs"));
      }
    });

    it("offers a click when the spiral's video did not come up", async () => {
      const { v } = video("7");
      const s = spiral({ vrAfter: 1e9 });
      const h = env({ video: () => v, spiral: () => s.sp });
      assert.equal(await handOff(h.e, "7", 0, { mode: "video", spiralStereo: "sbs" }), "fallback");
      await h.fallback()!();
      assert.equal(s.calls.length, 2);
    });
  });
});
