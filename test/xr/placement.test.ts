import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PANEL_H, PANEL_W, headingYaw, rigFromPose } from "../../src/xr/placement.ts";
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

  it("puts the rig under the head, turned to its heading, eyes clamped to a sane height", () => {
    const r = rigFromPose({ x: 1, y: 1.65, z: 2 }, yawQuat(Math.PI / 2), 0);
    assert.deepEqual([r.x, r.z, r.floorY], [1, 2, 0]);
    close(r.yaw, Math.PI / 2);
    close(r.eye, 1.65);
    assert.equal(rigFromPose({ x: 0, y: 0.1, z: 0 }, yawQuat(0), 0).eye, 0.9, "head on the floor (bad tracking)");
    assert.equal(rigFromPose({ x: 0, y: 0, z: 0 }, yawQuat(0), -1.5).eye, 1.5, "local space: floor assumed 1.5 m down");
  });

  it("the console is a 16:9 panel", () => {
    close(PANEL_H / PANEL_W, 9 / 16);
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
