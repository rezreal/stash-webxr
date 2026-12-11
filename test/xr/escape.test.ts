import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { firstPoseWatchdog, installPageExits } from "../../src/xr/escape.ts";
import { navButtonVisible } from "../../src/xr/capabilities.ts";

function fakeTimers() {
  const pending = new Map<number, () => void>();
  let n = 0;
  return {
    setTimeout: (fn: () => void) => (pending.set(++n, fn), n),
    clearTimeout: (id: unknown) => void pending.delete(id as number),
    fireAll: () => [...pending.values()].forEach((f) => f()),
    pending,
  };
}

function fakeDoc() {
  const handlers = new Map<string, Set<(e: { key?: string }) => void>>();
  return {
    visibilityState: "visible",
    addEventListener: (t: string, fn: (e: { key?: string }) => void) => void (handlers.get(t) ?? handlers.set(t, new Set()).get(t)!).add(fn),
    removeEventListener: (t: string, fn: (e: { key?: string }) => void) => void handlers.get(t)?.delete(fn),
    fire(t: string, e: { key?: string } = {}) {
      for (const f of handlers.get(t) ?? []) f(e);
    },
  };
}

describe("ways out of a session", () => {
  it("ends the session when no head pose arrives in time", () => {
    const t = fakeTimers();
    let failed = 0;
    firstPoseWatchdog(t, () => failed++);
    t.fireAll();
    assert.equal(failed, 1);
  });

  it("stops waiting once a pose arrived", () => {
    const t = fakeTimers();
    let failed = 0;
    const w = firstPoseWatchdog(t, () => failed++);
    w.posed();
    t.fireAll();
    assert.equal(failed, 0);
    assert.equal(t.pending.size, 0);
  });

  it("Escape and a hidden page end it; other keys and uninstall do not", () => {
    const doc = fakeDoc();
    const why: string[] = [];
    const off = installPageExits(doc, (w) => why.push(w));
    doc.fire("keydown", { key: "a" });
    doc.fire("keydown", { key: "Escape" });
    doc.fire("visibilitychange");
    doc.visibilityState = "hidden";
    doc.fire("visibilitychange");
    off();
    doc.fire("keydown", { key: "Escape" });
    assert.deepEqual(why, ["Escape", "page hidden"]);
  });
});

describe("navbar VR button", () => {
  it("shows only where immersive VR can start, or on http to explain https", async () => {
    const xr = (ok: boolean) => ({ isSessionSupported: async () => ok });
    assert.equal(await navButtonVisible({ isSecureContext: true, xr: xr(true), scope: {} }), true);
    assert.equal(await navButtonVisible({ isSecureContext: true, xr: xr(false), scope: {} }), false, "desktop browser without a headset");
    assert.equal(await navButtonVisible({ isSecureContext: true, scope: {} }), false);
    assert.equal(
      await navButtonVisible({ isSecureContext: true, xr: { isSessionSupported: async () => { throw new Error("x"); } }, scope: {} }),
      false,
    );
    assert.equal(await navButtonVisible({ isSecureContext: false, scope: {} }), true);
  });
});
