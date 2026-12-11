import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { factsRows, loadFacts, navButtonVisible, probeCapabilities, rowsText, saveFacts, sessionFacts, supportedModes } from "../src/xr/capabilities.ts";

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe("capabilities probe", () => {
  it("can enter with WebXR and immersive-vr on a secure page", async () => {
    const p = await probeCapabilities({
      isSecureContext: true,
      xr: { isSessionSupported: async (m) => m === "immersive-vr" },
      scope: { XRWebGLBinding: function () {}, XRHand: function () {} },
    });
    assert.equal(p.canEnter, true);
    const byLabel = Object.fromEntries(p.rows.map((r) => [r.label, r.value]));
    assert.equal(byLabel["immersive-vr"], "yes");
    assert.equal(byLabel["immersive-ar"], "no");
    assert.equal(byLabel["WebXR Layers API (XRWebGLBinding)"], "exposed");
    assert.equal(byLabel["Media layers (XRMediaBinding)"], "not exposed");
  });

  it("explains why not", async () => {
    assert.match((await probeCapabilities({ isSecureContext: false, scope: {} })).reason!, /https/);
    assert.match((await probeCapabilities({ isSecureContext: true, scope: {} })).reason!, /navigator\.xr/);
    const no = await probeCapabilities({ isSecureContext: true, xr: { isSessionSupported: async () => false }, scope: {} });
    assert.equal(no.canEnter, false);
    const err = await probeCapabilities({
      isSecureContext: true,
      xr: {
        isSessionSupported: async () => {
          throw new Error("denied");
        },
      },
      scope: {},
    });
    assert.equal(err.canEnter, true, "an erroring check does not block trying");
    assert.match(rowsText(err.rows), /immersive-vr: error: denied/);
  });
});

describe("AR (passthrough)", () => {
  const both = { isSessionSupported: async (m: string) => m === "immersive-vr" || m === "immersive-ar" };
  const arOnly = { isSessionSupported: async (m: string) => m === "immersive-ar" };
  it("offers Enter AR next to Enter VR where immersive-ar is supported", async () => {
    const p = await probeCapabilities({ isSecureContext: true, xr: both, scope: {} });
    assert.deepEqual([p.canEnter, p.canEnterAR, p.reason], [true, true, undefined]);
    const vrOnly = await probeCapabilities({ isSecureContext: true, xr: { isSessionSupported: async (m) => m === "immersive-vr" }, scope: {} });
    assert.equal(vrOnly.canEnterAR, false);
  });

  it("an AR-only browser gets Enter AR and no complaint", async () => {
    const p = await probeCapabilities({ isSecureContext: true, xr: arOnly, scope: {} });
    assert.deepEqual([p.canEnter, p.canEnterAR, p.reason], [false, true, undefined]);
    assert.equal(await navButtonVisible({ isSecureContext: true, xr: arOnly, scope: {} }), true);
    assert.equal(await navButtonVisible({ isSecureContext: true, xr: { isSessionSupported: async () => false }, scope: {} }), false);
  });

  it("never on an insecure page", async () => {
    const p = await probeCapabilities({ isSecureContext: false, xr: both, scope: {} });
    assert.equal(p.canEnterAR, false);
  });
});

describe("session facts", () => {
  it("are remembered and listed", () => {
    const f = sessionFacts(
      {
        enabledFeatures: ["viewer", "local", "local-floor", "hand-tracking"],
        frameRate: 90,
        supportedFrameRates: [72, 90],
        inputSources: [{ handedness: "right", targetRayMode: "tracked-pointer", profiles: ["pico-4", "generic-trigger"] }, { handedness: "left", targetRayMode: "tracked-pointer", hand: {} }],
      },
      "local-floor",
      "XRWebGLLayer",
      new Date("2026-12-11T10:00:00.000Z"),
    );
    const storage = memoryStorage();
    saveFacts(storage, f);
    const back = loadFacts(storage)!;
    assert.deepEqual(back, f);
    const text = rowsText(factsRows(back));
    assert.match(text, /local-floor: granted/);
    assert.match(text, /bounded-floor: not granted/);
    assert.match(text, /hand-tracking: granted/);
    assert.match(text, /Input sources: right \/ tracked-pointer \/ pico-4; left \/ tracked-pointer \/ hand/);
    assert.match(text, /Supported frame rates: 72, 90/);
  });

  it("ignores garbage in storage", () => {
    const s = memoryStorage();
    s.setItem("webxr:lastSession", "{nope");
    assert.equal(loadFacts(s), null);
    s.setItem("webxr:lastSession", JSON.stringify({ at: 1 }));
    assert.equal(loadFacts(s), null);
    assert.equal(loadFacts(undefined), null);
  });

  it("says when enabledFeatures is not reported", () => {
    const text = rowsText(factsRows(sessionFacts({}, "local", "XRWebGLLayer")));
    assert.match(text, /Granted features: not reported/);
    assert.doesNotMatch(text, /hand-tracking/);
  });
});

describe("supportedModes", () => {
  it("reports VR and AR as isSessionSupported says", async () => {
    const xr = { isSessionSupported: async (m: string) => m === "immersive-ar" };
    assert.deepEqual(await supportedModes({ isSecureContext: true, xr, scope: {} }), { vr: false, ar: true });
  });

  it("is all false on plain http, without navigator.xr, and when the probe throws", async () => {
    const yes = { isSessionSupported: async () => true };
    assert.deepEqual(await supportedModes({ isSecureContext: false, xr: yes, scope: {} }), { vr: false, ar: false });
    assert.deepEqual(await supportedModes({ isSecureContext: true, scope: {} }), { vr: false, ar: false });
    const boom = {
      isSessionSupported: async (m: string) => {
        if (m === "immersive-vr") throw new Error("x");
        return true;
      },
    };
    assert.deepEqual(await supportedModes({ isSecureContext: true, xr: boom, scope: {} }), { vr: false, ar: true });
  });
});
