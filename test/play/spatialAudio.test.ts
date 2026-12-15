import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BEHIND_HZ, OPEN_HZ, ORIGINAL, channelCutoffs, channelGains, cutoffHz, earGains, type ChannelGains } from "../../src/play/spatialAudio.ts";
import { VIEW_FIELD, readSceneView, writeSceneView } from "../../src/play/sceneView.ts";
import { playerLayout, type PlayerView } from "../../src/vrui/playerLayout.ts";

const deg = (d: number) => (d * Math.PI) / 180;
const near = (a: ChannelGains, b: ChannelGains, eps = 1e-6) => {
  for (const k of ["ll", "lr", "rl", "rr"] as const) assert.ok(Math.abs(a[k] - b[k]) < eps, `${k}: ${a[k]} vs ${b[k]}`);
};

describe("spatial sound of a 180° scene", () => {
  it("facing the scene's front: the stereo track as recorded", () => {
    near(channelGains({ x: 0, z: 0, yaw: 0 }, null), ORIGINAL);
  });

  it("turned right: the scene sounds from your left", () => {
    const g = channelGains({ x: 0, z: 0, yaw: deg(90) }, null);
    // the right channel now ahead-left of you at full level, the left one behind-left a little quieter
    assert.ok(Math.abs(g.rl - 1) < 1e-9 && g.ll > 0.7 && g.ll < 0.8, "both channels in the left ear");
    assert.ok(g.lr < 1e-6 && g.rr < 1e-6, "nothing in the right ear");
  });

  it("turned around: from behind, left and right swapped, quieter", () => {
    const g = channelGains({ x: 0, z: 0, yaw: deg(180) }, null);
    assert.ok(g.ll < 1e-6 && g.rr < 1e-6);
    assert.ok(g.lr > 0.5 && g.lr < 0.6 && Math.abs(g.lr - g.rl) < 1e-9);
  });

  it("only the direction counts: leaning in changes nothing", () => {
    near(channelGains({ x: 0.4, z: -0.5, yaw: deg(20) }, null), channelGains({ x: 0, z: 0, yaw: deg(20) }, null));
  });

  it("a source straight ahead goes to both ears at equal power", () => {
    const [l, r] = earGains(0);
    assert.ok(Math.abs(l - r) < 1e-9 && Math.abs(l * l + r * r - 1) < 1e-9);
  });
});

describe("from behind, a little duller", () => {
  it("ahead and to the sides nothing is cut; straight behind from BEHIND_HZ", () => {
    assert.equal(cutoffHz(0), OPEN_HZ);
    assert.equal(cutoffHz(deg(-90)), OPEN_HZ);
    assert.ok(Math.abs(cutoffHz(deg(180)) - BEHIND_HZ) < 1e-6);
    assert.ok(Math.abs(cutoffHz(deg(-180)) - BEHIND_HZ) < 1e-6);
    // a full turn and more is the same direction
    assert.ok(Math.abs(cutoffHz(deg(540)) - BEHIND_HZ) < 1e-6);
  });

  it("falls steadily as a channel moves round behind you, and stays subtle", () => {
    let last = OPEN_HZ;
    for (let d = 90; d <= 180; d += 10) {
      const f = cutoffHz(deg(d));
      assert.ok(f <= last + 1e-9);
      last = f;
    }
    assert.ok(BEHIND_HZ >= 5000, "a gentle cut, not a wall");
  });

  it("facing the scene nothing is cut; turned around both channels are", () => {
    assert.deepEqual(channelCutoffs({ x: 0, z: 0, yaw: 0 }, null), [OPEN_HZ, OPEN_HZ]);
    const [l, r] = channelCutoffs({ x: 0, z: 0, yaw: deg(180) }, null);
    assert.ok(l < 10000 && r < 10000 && Math.abs(l - r) < 1e-6);
    // turned 1.5 times round: the same as turned half round
    const [l2] = channelCutoffs({ x: 0, z: 0, yaw: deg(540) }, null);
    assert.ok(Math.abs(l2 - l) < 1e-6);
  });
});

describe("spatial sound of a flat screen", () => {
  const screen = { z: -3.4, widthM: 3.92, refDist: 3.4 };
  it("comes from the screen's edges where you stand", () => {
    const g = channelGains({ x: 0, z: 0, yaw: 0 }, screen);
    assert.ok(g.ll > 0.95 && g.rr > 0.95 && g.lr < 0.2 && g.rl < 0.2);
    // stepped to the screen's right: the whole screen is on your left
    const side = channelGains({ x: 3, z: -3.4, yaw: 0 }, screen);
    assert.ok(side.ll > side.lr && side.rl > side.rr);
  });

  it("further back is quieter, closer is not louder", () => {
    const back = channelGains({ x: 0, z: 3.4, yaw: 0 }, screen);
    const here = channelGains({ x: 0, z: 0, yaw: 0 }, screen);
    const power = (g: ChannelGains) => g.ll ** 2 + g.lr ** 2;
    // twice as far: half the power
    assert.ok(Math.abs(power(back) - power(here) / 2) < 0.01);
    assert.ok(power(channelGains({ x: 0, z: -2.4, yaw: 0 }, screen)) <= 1 + 1e-9);
  });
});

describe("the sound setting", () => {
  it("is stored with the scene only when original", () => {
    assert.equal(writeSceneView({ spatialAudio: true }), null);
    assert.deepEqual(readSceneView({ [VIEW_FIELD]: writeSceneView({ spatialAudio: false }) }), { spatialAudio: false });
  });

  it("the console's button shows once the sound is routed", () => {
    const v: PlayerView = { sceneId: "1", title: "x", markers: [], durationSec: 60, timeSec: 0, playing: true, buffering: false, error: null, volume: 1, muted: false, soundBlocked: false, projection: "180-sbs", auto: true };
    const btn = (sound: PlayerView["sound"]) => playerLayout({ ...v, sound }).find((w) => w.kind === "button" && w.label.startsWith("Sound"));
    assert.equal(btn(null), undefined);
    const b = btn("spatial") as { label: string; active?: boolean; action: unknown };
    assert.equal(b.label, "Sound: Spatial");
    assert.equal(b.active, true);
    assert.deepEqual(b.action, { type: "player", cmd: { cmd: "sound" } });
    assert.equal((btn("original") as { label: string }).label, "Sound: Original");
  });
});
