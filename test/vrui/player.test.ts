import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_QUERY } from "../../src/stash/scenes.ts";
import { DEFAULT_PERFORMER_QUERY } from "../../src/stash/performers.ts";
import { VrUi } from "../../src/vrui/controller.ts";
import { layout, type UiState } from "../../src/vrui/layout.ts";
import { MAX_PLAYER_MARKERS, SEEK_BAR, VOLUME_BAR, playerLayout, statusText, type PlayerView } from "../../src/vrui/playerLayout.ts";
import { CANVAS_H, CANVAS_W, hitTest, sliderValue, type Action, type PlayerCmd, type Rect, type Widget } from "../../src/vrui/widgets.ts";
import { fakeSource, tick } from "./fakes.ts";

const markers = Array.from({ length: 20 }, (_, i) => ({ id: `m${i}`, title: `M${i}`, seconds: 30 * (i + 1), tag: "" }));

function view(p: Partial<PlayerView> = {}): PlayerView {
  return {
    sceneId: "7",
    title: "Scene 7",
    markers: markers.slice(0, 4),
    durationSec: 600,
    timeSec: 150,
    playing: true,
    buffering: false,
    error: null,
    volume: 0.8,
    muted: false,
    soundBlocked: false,
    projection: "180-sbs",
    auto: true,
    ...p,
  };
}

const centre = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2] as const;
const inside = (r: Rect) => r.x >= 0 && r.y >= 0 && r.x + r.w <= CANVAS_W && r.y + r.h <= CANVAS_H;
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const acts = (ws: Widget[]) => ws.filter((w): w is Extract<Widget, { action: Action }> => "action" in w);
const cmds = (ws: Widget[]) => acts(ws).flatMap((w) => (w.action.type === "player" ? [w.action.cmd] : []));
const button = (ws: Widget[], label: string) => ws.find((w) => w.kind === "button" && w.label === label);

describe("player console layout", () => {
  it("a Passthrough switch only where the session can show passthrough, lit while on", () => {
    const btn = (p: boolean | null | undefined) => playerLayout(view({ markers, passthrough: p })).find((w) => w.kind === "button" && w.label === "Passthrough");
    assert.equal(btn(undefined), undefined);
    assert.equal(btn(null), undefined);
    const on = btn(true)!;
    assert.deepEqual((on as { action: Action }).action, { type: "player", cmd: { cmd: "passthrough" } });
    assert.equal((on as { active?: boolean }).active, true);
    assert.equal((btn(false) as { active?: boolean }).active, false);
  });

  it("a Lens button only for fisheye, showing the lens", () => {
    const lens = (p: Partial<PlayerView>) => playerLayout(view(p)).find((w) => w.kind === "button" && w.label.startsWith("Lens"));
    assert.equal(lens({ projection: "180-sbs" }), undefined);
    const b = lens({ projection: "fisheye-sbs", fov: 200 })!;
    assert.equal((b as { label: string }).label, "Lens: 200°");
    assert.deepEqual((b as { action: Action }).action, { type: "player", cmd: { cmd: "lens" } });
  });

  it("Cut-out in VR and AR alike; Tune key swaps the markers for the chroma panel", () => {
    const labels = (p: Partial<PlayerView>) => playerLayout(view({ markers, ...p })).filter((w) => w.kind === "button").map((w) => (w as { label: string }).label);
    assert.ok(labels({ passthrough: null }).includes("Cut-out: Off"), "a VR-only session cuts out in the hall");
    assert.ok(labels({ passthrough: true, key: "alpha" }).includes("Cut-out: Alpha mask"));
    assert.ok(!labels({ passthrough: true, key: "alpha" }).includes("Tune key"));
    assert.ok(labels({ passthrough: true, key: "chroma" }).includes("Tune key"));
    const tuned = playerLayout(view({ markers, passthrough: true, key: "chroma", tuning: true, chroma: { color: "#0047bb", similarity: 0.3, smoothness: 0.1, spill: 0.1 } }));
    const sliders = tuned.filter((w) => w.kind === "slider" && w.action.type === "player" && w.action.cmd.cmd === "chroma");
    assert.equal(sliders.length, 3);
    assert.ok(tuned.some((w) => w.kind === "button" && w.label === "Screen: Blue"));
    assert.ok(!tuned.some((w) => w.kind === "button" && w.action.type === "player" && w.action.cmd.cmd === "seek"), "no markers while tuning");
    for (const w of tuned) assert.ok(inside(w.rect));
    const a = acts(tuned);
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) assert.ok(!overlap(a[i]!.rect, a[j]!.rect), `${JSON.stringify(a[i]!.action)} overlaps ${JSON.stringify(a[j]!.action)}`);
  });

  it("has every control, on the canvas, none overlapping", () => {
    const ws = playerLayout(view({ markers, passthrough: false, projection: "fisheye-sbs", fov: 190, key: "chroma" }));
    for (const w of ws) assert.ok(inside(w.rect), `${w.kind} ${JSON.stringify(w.rect)} off the canvas`);
    const a = acts(ws);
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) assert.ok(!overlap(a[i]!.rect, a[j]!.rect), `${JSON.stringify(a[i]!.action)} overlaps ${JSON.stringify(a[j]!.action)}`);
    const kinds = new Set(cmds(ws).map((c) => c.cmd));
    for (const k of ["toggle", "skip", "seekBar", "seek", "volumeBar", "mute", "projection", "hideConsole", "passthrough", "lens", "key", "tuneKey"] as const) assert.ok(kinds.has(k), `no ${k}`);
    assert.ok(a.some((w) => w.action.type === "stopPlayer"), "Back to the library");
    assert.ok(a.some((w) => w.action.type === "exit"));
    assert.deepEqual(cmds(ws).filter((c) => c.cmd === "skip").map((c) => (c as { delta: number }).delta), [-10, 10]);
  });

  it("the seek bar shows the time and the markers; hitting it reports where", () => {
    const ws = playerLayout(view());
    const bar = ws.find((w) => w.kind === "slider" && w.rect === SEEK_BAR);
    assert.ok(bar && bar.kind === "slider");
    assert.equal(bar.value, 0.25);
    assert.deepEqual(bar.ticks, [0.05, 0.1, 0.15, 0.2]);
    const hit = hitTest(ws, SEEK_BAR.x + SEEK_BAR.w * 0.75, SEEK_BAR.y + 10);
    assert.equal(hit, bar);
    assert.equal(sliderValue(SEEK_BAR, SEEK_BAR.x + SEEK_BAR.w * 0.75), 0.75);
    assert.equal(sliderValue(SEEK_BAR, 0), 0);
    assert.equal(sliderValue(SEEK_BAR, 99999), 1);
  });

  it("markers become seek buttons, at most MAX_PLAYER_MARKERS", () => {
    const ws = playerLayout(view({ markers }));
    const seeks = cmds(ws).filter((c): c is Extract<PlayerCmd, { cmd: "seek" }> => c.cmd === "seek");
    assert.equal(seeks.length, MAX_PLAYER_MARKERS);
    assert.deepEqual(seeks.slice(0, 2).map((c) => c.sec), [30, 60]);
    assert.ok(ws.some((w) => w.kind === "text" && w.text === `Markers (first ${MAX_PLAYER_MARKERS} of 20)`));
    assert.ok(!playerLayout(view({ markers: [] })).some((w) => w.kind === "text" && w.text.startsWith("Markers")));
  });

  it("labels follow the state", () => {
    assert.ok(button(playerLayout(view({ playing: true })), "❚❚ Pause"));
    assert.ok(button(playerLayout(view({ playing: false })), "▶ Play"));
    assert.ok(button(playerLayout(view()), "View: 180° 3D (SBS) · auto"));
    assert.ok(button(playerLayout(view({ projection: "flat", auto: false })), "View: Flat 2D"));
    const blocked = playerLayout(view({ soundBlocked: true }));
    assert.ok(button(blocked, "Unmute"));
    assert.ok(blocked.some((w) => w.kind === "text" && w.text.includes("without sound")));
    const muted = playerLayout(view({ muted: true }));
    assert.equal((muted.find((w) => w.kind === "slider" && w.rect === VOLUME_BAR) as { value: number }).value, 0);
    assert.ok(playerLayout(view({ timeSec: 75, playing: false })).some((w) => w.kind === "text" && w.text === "1:15 / 10:00 · Paused"));
    const err = playerLayout(view({ error: "nope" }));
    assert.ok(err.some((w) => w.kind === "text" && w.text === "nope" && w.tone === "error"));
  });

  it("layout() shows it in the player view", () => {
    const s: UiState = {
      view: "player",
      previous: "detail",
      browse: "scenes",
      pq: { ...DEFAULT_PERFORMER_QUERY },
      performerList: { status: "idle" },
      performerNames: {},
      query: { ...DEFAULT_QUERY },
      draftQ: "",
      list: { status: "idle" },
      detail: { status: "idle" },
      tags: { status: "idle" },
      performers: { status: "idle" },
      player: view(),
    };
    const ws = layout(s, { perPage: 12, infoRows: [] });
    assert.ok(button(ws, "◀ Library"));
    assert.ok(!ws.some((w) => w.kind === "button" && w.label === "Continue watching"), "not the library sidebar");
  });
});

describe("player in the controller", () => {
  function make(inVr: boolean) {
    const f = fakeSource(40);
    const started: [string, number][] = [];
    const commands: [PlayerCmd, number | undefined][] = [];
    let stops = 0;
    let findScene = 0;
    const orig = f.source.findScene;
    f.source.findScene = (id) => (findScene++, orig(id));
    const ui: VrUi = new VrUi({
      source: f.source,
      perPage: 12,
      playInVr: (scene, t) => {
        if (!inVr) return false;
        started.push([scene.id, t]);
        ui.showPlayer(view({ sceneId: scene.id, title: scene.title }));
        return true;
      },
      onPlayer: (c, v) => commands.push([c, v]),
      onStopPlayer: () => stops++,
      onExit: () => {},
      onRecenter: () => {},
      infoRows: () => [],
      onChange: () => {},
    });
    return { ui, started, commands, stops: () => stops, finds: () => findScene };
  }

  it("Play with the details at hand starts the in-VR player; Back returns to fresh details", async () => {
    const m = make(true);
    m.ui.start();
    m.ui.act({ type: "open", sceneId: "7" });
    await tick();
    m.ui.act({ type: "play", sceneId: "7", startSec: 42 });
    assert.deepEqual(m.started, [["7", 42]]);
    assert.equal(m.ui.state.view, "player");
    assert.equal(m.ui.openSceneId(), "7", "the picked cover stays picked");

    const seek = m.ui.widgets().find((w) => w.kind === "slider" && w.rect === SEEK_BAR)!;
    m.ui.act((seek as { action: Action }).action, 0.5);
    assert.deepEqual(m.commands, [[{ cmd: "seekBar" }, 0.5]]);

    const before = m.finds();
    m.ui.back();
    assert.equal(m.stops(), 1);
    assert.equal(m.ui.state.view, "detail");
    assert.equal(m.ui.state.detail.status, "loading");
    assert.ok("value" in m.ui.state.detail && m.ui.state.detail.value, "keeps showing the old details while reloading");
    await tick();
    assert.equal(m.finds(), before + 1);
    assert.equal(m.ui.state.player, undefined);
    m.ui.act({ type: "player", cmd: { cmd: "toggle" } });
    assert.equal(m.commands.length, 1, "player controls do nothing outside the player");
  });

  it("when the player declines (another plugin's video shows), the details stay", async () => {
    const m = make(false);
    m.ui.start();
    m.ui.act({ type: "open", sceneId: "7" });
    await tick();
    m.ui.act({ type: "play", sceneId: "7", startSec: 0 });
    assert.deepEqual(m.started, []);
    assert.equal(m.ui.state.view, "detail");
  });

  it("redraws only when something shown changed", async () => {
    let changes = 0;
    const f = fakeSource(4);
    const ui = new VrUi({ source: f.source, perPage: 12, playInVr: () => true, onExit: () => {}, onRecenter: () => {}, infoRows: () => [], onChange: () => changes++ });
    ui.showPlayer(view());
    const n = changes;
    ui.updatePlayer({ timeSec: 150, playing: true });
    assert.equal(changes, n);
    ui.updatePlayer({ timeSec: 151 });
    assert.equal(changes, n + 1);
    assert.equal(ui.state.player?.timeSec, 151);
  });
});

describe("statusText", () => {
  it("shows a playback rate another plugin set, and nothing at 1", () => {
    assert.ok(!statusText(view()).includes("×"));
    assert.ok(!statusText(view({ rate: 1 })).includes("×"));
    assert.ok(statusText(view({ rate: 0.5 })).endsWith("· 0.5×"));
    assert.ok(statusText(view({ rate: 0.333 })).endsWith("· 0.33×"));
  });
});
