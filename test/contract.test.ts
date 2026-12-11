import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createStashXR, installStashXR, type StashXRScreen, type WindowLike } from "../src/contract.ts";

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
});
