import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PANEL_H, PANEL_W, headingYaw, placeInFront, screenOf } from "../../src/xr/placement.ts";
import { pageStep } from "../../src/xr/stick.ts";

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const yawQuat = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });

describe("panel placement", () => {
  it("heading of a pose, ignoring pitch", () => {
    close(headingYaw({ x: 0, y: 0, z: 0, w: 1 }), 0);
    close(headingYaw(yawQuat(Math.PI / 2)), Math.PI / 2);
    // pitched down 30° while turned 45°: still 45°
    const yaw = Math.PI / 4, pitch = -Math.PI / 6;
    const qy = yawQuat(yaw);
    const qx = { x: Math.sin(pitch / 2), y: 0, z: 0, w: Math.cos(pitch / 2) };
    const q = { // qy * qx
      w: qy.w * qx.w - qy.y * 0 - 0 - 0,
      x: qy.w * qx.x,
      y: qy.y * qx.w,
      z: -qy.y * qx.x,
    };
    close(headingYaw(q), yaw, 1e-9);
  });

  it("stands `distance` ahead, a little below the eyes, facing the viewer", () => {
    const head = { x: 1, y: 1.6, z: 2 };
    const p = placeInFront(head, yawQuat(Math.PI / 2), 2); // looking down -X
    close(p.centre.x, -1);
    close(p.centre.z, 2);
    close(p.centre.y, 1.48);
    const s = screenOf(p);
    // normal = right x up must point back at the head
    const n = { x: s.right.y * s.up.z - s.right.z * s.up.y, y: s.right.z * s.up.x - s.right.x * s.up.z, z: s.right.x * s.up.y - s.right.y * s.up.x };
    const toHead = { x: head.x - s.origin.x, y: 0, z: head.z - s.origin.z };
    assert.ok(n.x * toHead.x + n.z * toHead.z > 0);
    close(Math.hypot(s.right.x, s.right.y, s.right.z), 1);
    assert.equal(s.widthM, PANEL_W);
    assert.deepEqual(s.viewport, { width: 2048, height: 1152 });
    close(s.heightM / s.widthM, PANEL_H / PANEL_W);
    // right points to the viewer's right: looking down -X, right is -Z
    close(s.right.z, -1);
  });
});

describe("thumbstick paging", () => {
  it("steps once per flick and needs to return to centre", () => {
    const st = { armed: true };
    assert.equal(pageStep(st, [0, 0, 0, 0.9]), 1);
    assert.equal(pageStep(st, [0, 0, 0, 0.95]), 0);
    assert.equal(pageStep(st, [0, 0, 0, 0.5]), 0);
    assert.equal(pageStep(st, [0, 0, 0, 0.1]), 0);
    assert.equal(pageStep(st, [0, 0, -0.8, 0.1]), -1, "left = previous");
  });
  it("falls back to the first axis pair", () => {
    assert.equal(pageStep({ armed: true }, [0, -0.9]), -1);
    assert.equal(pageStep({ armed: true }, []), 0);
  });
});
