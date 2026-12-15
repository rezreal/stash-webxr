import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { HUD_DEFAULT_WIDTH_M, createStashXR, installStashXR, type StashXRScreen, type WindowLike } from "../src/contract.ts";

const session = { id: "s" } as unknown as XRSession;
const ref = { id: "r" } as unknown as XRReferenceSpace;
const frame = { id: "f" } as unknown as XRFrame;
const screen: StashXRScreen = { origin: { x: 0, y: 1.3, z: -2 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, widthM: 2.2, heightM: 1.24, viewport: { width: 2048, height: 1152 } };

describe("stashXR contract", () => {
  it("tells session listeners the current session at once, then every change, until unsubscribed", () => {
    const c = createStashXR();
    const seen: (XRSession | null)[] = [];
    const off = c.api.onSession((s) => seen.push(s));
    c.setSession(session, ref);
    assert.equal(c.api.session, session);
    assert.equal(c.api.refSpace, ref);
    c.setSession(session, ref); // no change, no call
    c.setSession(null, null);
    off();
    c.setSession(session, ref);
    assert.deepEqual(seen, [null, session, null]);
  });

  it("runs frame listeners with frame and reference space; a throwing one does not stop the others", () => {
    const errors: unknown[] = [];
    const c = createStashXR((...a) => errors.push(a));
    const got: unknown[] = [];
    c.api.onFrame(() => {
      throw new Error("boom");
    });
    const off = c.api.onFrame((f, r) => got.push([f, r]));
    c.frame(frame, ref);
    off();
    c.frame(frame, ref);
    assert.deepEqual(got, [[frame, ref]]);
    assert.equal(errors.length, 2);
  });

  it("screen() is null outside a session and a fresh copy inside", () => {
    const c = createStashXR();
    c.setScreen(() => screen);
    assert.equal(c.api.screen(), null);
    c.setSession(session, ref);
    const s = c.api.screen()!;
    assert.deepEqual(s, screen);
    s.origin.x = 99;
    s.viewport!.width = 1;
    assert.equal(c.api.screen()!.origin.x, 0);
    assert.equal(c.api.screen()!.viewport!.width, 2048);
    c.setSession(null, null);
    assert.equal(c.api.screen(), null);
    c.setSession(session, ref);
    assert.equal(c.api.screen(), null, "the screen getter goes with the session");
  });

  it("installs once on window and announces it", () => {
    const events: Event[] = [];
    const win = { dispatchEvent: (e: Event) => (events.push(e), true) } as WindowLike;
    const a = installStashXR(win, (api) => ({ type: "stashxr:ready", api }) as unknown as Event);
    const b = installStashXR(win, () => ({ type: "again" }) as unknown as Event);
    assert.equal(a, b);
    assert.equal(win.stashXR, a.api);
    assert.equal(events.length, 1);
    assert.equal(a.api.version, 1);
  });

  it("screen() copies content and frameRect", () => {
    const c = createStashXR();
    const video: StashXRScreen = { ...screen, viewport: { width: 1920, height: 1080 }, content: "video", frameRect: { x: 0, y: 0, width: 1920, height: 1080 } };
    c.setScreen(() => video);
    c.setSession(session, ref);
    const s = c.api.screen()!;
    assert.equal(s.content, "video");
    assert.deepEqual(s.frameRect, { x: 0, y: 0, width: 1920, height: 1080 });
    s.frameRect!.x = 5;
    assert.equal(c.api.screen()!.frameRect!.x, 0);
  });

  it("enter() and supports() go to the hooks; false without them or when they fail", async () => {
    const errors: unknown[] = [];
    const c = createStashXR((...a) => errors.push(a));
    assert.equal(await c.api.enter!(), false);
    assert.deepEqual(await c.api.supports!(), { vr: false, ar: false });
    const modes: string[] = [];
    c.setHooks({ enter: async (m) => (modes.push(m), true), supports: async () => ({ vr: true, ar: true }) });
    assert.equal(await c.api.enter!(), true);
    assert.equal(await c.api.enter!({ mode: "ar" }), true);
    assert.equal(await c.api.enter!({ mode: "vr" }), true);
    assert.deepEqual(modes, ["vr", "ar", "vr"]);
    assert.deepEqual(await c.api.supports!(), { vr: true, ar: true });
    c.setHooks({
      enter: async () => {
        throw new Error("refused");
      },
      supports: async () => {
        throw new Error("no");
      },
    });
    assert.equal(await c.api.enter!(), false);
    assert.deepEqual(await c.api.supports!(), { vr: false, ar: false });
    assert.equal(errors.length, 1);
  });

  it("focusVideo(): the latest request wins; a stale release() changes nothing", () => {
    const c = createStashXR();
    let changes = 0;
    const off = c.onFocusChange(() => changes++);
    const video = () => null;
    const releaseA = c.api.focusVideo!({ video, sceneId: "1" });
    assert.equal(c.focus()!.video, video);
    assert.equal(c.focus()!.sceneId, "1");
    const releaseB = c.api.focusVideo!({ video, sceneId: "2" });
    releaseA();
    assert.equal(c.focus()!.sceneId, "2");
    releaseB();
    assert.equal(c.focus(), null);
    releaseB();
    off();
    c.api.focusVideo!({ video, sceneId: "3" });
    assert.equal(changes, 3);
    assert.throws(() => c.api.focusVideo!({ video: null as unknown as () => null, sceneId: "x" }), TypeError);
  });

  it("focusVideo() can be asked for before a session and outlives it", () => {
    const c = createStashXR();
    c.api.focusVideo!({ video: () => null, sceneId: "1" });
    c.setSession(session, ref);
    c.setSession(null, null);
    assert.equal(c.focus()!.sceneId, "1");
  });

  it("hud(): default width, update() bumps the version, onSelect listeners, remove()", () => {
    const errors: unknown[] = [];
    const c = createStashXR((...a) => errors.push(a));
    let changes = 0;
    c.onFocusChange(() => changes++);
    const canvas = { width: 800, height: 200 } as HTMLCanvasElement;
    const h = c.api.hud!(canvas);
    const wide = c.api.hud!(canvas, { placement: "below", widthM: 2.5 });
    const bad = c.api.hud!(canvas, { widthM: -1 });
    const [e, w, b] = c.huds();
    assert.equal(e!.canvas, canvas);
    assert.equal(e!.placement, "below");
    assert.equal(e!.widthM, HUD_DEFAULT_WIDTH_M);
    assert.equal(w!.widthM, 2.5);
    assert.equal(b!.widthM, HUD_DEFAULT_WIDTH_M);
    assert.equal(e!.version, 0);
    h.update();
    h.update();
    assert.equal(e!.version, 2);
    const got: number[][] = [];
    const off = h.onSelect((x, y) => got.push([x, y]));
    h.onSelect(() => {
      throw new Error("boom");
    });
    e!.select(10, 20);
    off();
    e!.select(1, 2);
    assert.deepEqual(got, [[10, 20]]);
    assert.equal(errors.length, 2);
    h.remove();
    h.remove();
    h.update();
    assert.equal(e!.version, 2);
    assert.deepEqual(c.huds(), [w, b]);
    wide.remove();
    bad.remove();
    assert.equal(c.huds().length, 0);
    assert.equal(changes, 6);
  });

  it("playback(): null outside a session; listeners get the current value at once, then real changes only", () => {
    const errors: unknown[] = [];
    const c = createStashXR((...a) => errors.push(a));
    const video = { id: "v" } as unknown as HTMLVideoElement;
    const other = { id: "w" } as unknown as HTMLVideoElement;
    // outside a session nothing plays
    c.setPlayback({ sceneId: "7", video, source: "library" });
    assert.equal(c.api.playback!(), null);
    c.setSession(session, ref);
    const seen: unknown[] = [];
    const off = c.api.onPlayback!((p) => seen.push(p && { ...p }));
    c.api.onPlayback!(() => {
      throw new Error("boom");
    });
    c.setPlayback({ sceneId: "7", video, source: "library" });
    c.setPlayback({ sceneId: "7", video, source: "library" }); // same: no call
    c.setPlayback({ sceneId: "7", video: other, source: "library" }); // a swapped element is a change
    c.setPlayback({ sceneId: "7", video: other, source: "page" });
    c.setPlayback({ sceneId: "8", video: other, source: "page" });
    c.setPlayback(null);
    c.setPlayback(null);
    off();
    c.setPlayback({ sceneId: "9", video, source: "library" });
    assert.deepEqual(seen, [
      null,
      { sceneId: "7", video, source: "library" },
      { sceneId: "7", video: other, source: "library" },
      { sceneId: "7", video: other, source: "page" },
      { sceneId: "8", video: other, source: "page" },
      null,
    ]);
    // the throwing listener ran (and was logged) every time, without stopping the others
    assert.equal(errors.length, 7);
  });

  it("playback() is a fresh copy and ends with the session, before session listeners hear of it", () => {
    const c = createStashXR();
    const video = { id: "v" } as unknown as HTMLVideoElement;
    c.setSession(session, ref);
    c.setPlayback({ sceneId: "7", video, source: "library" });
    const p = c.api.playback!()!;
    p.sceneId = "x";
    assert.equal(c.api.playback!()!.sceneId, "7");
    assert.equal(c.api.playback!()!.video, video);
    const order: string[] = [];
    c.api.onPlayback!((x) => order.push(`playback ${x ? x.sceneId : "null"}`));
    c.api.onSession((s) => order.push(`session ${s ? "on" : "off"}`));
    c.setSession(null, null);
    assert.equal(c.api.playback!(), null);
    assert.deepEqual(order, ["playback 7", "session on", "playback null", "session off"]);
  });
});

describe("palette", () => {
  const pal = { source: "theme" as const, dark: true, surface: "#30404d", surfaceAlt: "#394b59", edge: "#3c7fa6", text: "#f5f8fa", muted: "#bfccd6", primary: "#137cbd", onPrimary: "#ffffff", accent: "#48aff0", error: "#ff7a7a" };
  it("is null outside a session, the colors inside, and cleared when the session ends", () => {
    const c = createStashXR(() => {});
    assert.equal(c.api.palette?.(), null);
    c.setPalette(pal);
    assert.equal(c.api.palette?.(), null, "no session yet");
    c.setSession(session, ref);
    assert.deepEqual(c.api.palette?.(), pal);
    const got = c.api.palette!()!;
    got.surface = "#000000";
    assert.equal(c.api.palette!()!.surface, "#30404d", "a copy per call");
    c.setSession(null, null);
    assert.equal(c.api.palette?.(), null);
    c.setSession(session, ref);
    assert.equal(c.api.palette?.(), null, "a new session sets its own");
  });
});

describe("gaze", () => {
  const g = { x: 10, y: 20, outsideDeg: 0, source: "head" as const, at: 123 };
  it("is null without a session, without a video, and after the session", () => {
    const c = createStashXR(() => {});
    assert.equal(c.api.gaze?.(), null);
    c.setGaze(() => g);
    assert.equal(c.api.gaze?.(), null, "no session yet");
    c.setSession(session, ref);
    assert.deepEqual(c.api.gaze?.(), g);
    c.setGaze(() => null);
    assert.equal(c.api.gaze?.(), null, "no video");
    c.setGaze(() => g);
    c.setSession(null, null);
    assert.equal(c.api.gaze?.(), null);
    c.setSession(session, ref);
    assert.equal(c.api.gaze?.(), null, "a new session sets its own");
  });

  it("a copy per call; never a broken value; a throwing source is null", () => {
    const errors: unknown[] = [];
    const c = createStashXR((...a) => errors.push(a));
    c.setSession(session, ref);
    c.setGaze(() => g);
    const got = c.api.gaze!()!;
    got.x = 999;
    assert.equal(c.api.gaze!()!.x, 10);
    c.setGaze(() => ({ ...g, y: NaN }));
    assert.equal(c.api.gaze?.(), null);
    c.setGaze(() => ({ ...g, source: "nose" as unknown as "head" }));
    assert.equal(c.api.gaze!()!.source, "head");
    c.setGaze(() => {
      throw new Error("boom");
    });
    assert.equal(c.api.gaze?.(), null);
    assert.equal(errors.length, 1);
  });
});
