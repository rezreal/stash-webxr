import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SceneViewWriter, VIEW_FIELD, readSceneView, writeSceneView } from "../../src/play/sceneView.ts";
import { stashSceneSource, toDetail } from "../../src/stash/scenes.ts";

describe("a scene's VR view, kept in its custom fields", () => {
  it("reads the webxr_view field, as JSON text or an object; ignores what it does not know", () => {
    assert.deepEqual(readSceneView({ [VIEW_FIELD]: '{"projection":"180-sbs"}', other_plugin: "x" }), { projection: "180-sbs" });
    assert.deepEqual(readSceneView({ [VIEW_FIELD]: { projection: "360-tb" } }), { projection: "360-tb" });
    assert.equal(readSceneView({ [VIEW_FIELD]: '{"projection":"sideways"}' }), null);
    assert.equal(readSceneView({ [VIEW_FIELD]: "{nope" }), null);
    assert.equal(readSceneView({}), null);
    assert.equal(readSceneView(null), null);
  });

  it("keeps a scene's passthrough choice beside its projection", () => {
    assert.deepEqual(readSceneView({ [VIEW_FIELD]: '{"projection":"180-sbs","passthrough":true}' }), { projection: "180-sbs", passthrough: true });
    assert.deepEqual(readSceneView({ [VIEW_FIELD]: '{"passthrough":false}' }), { passthrough: false });
    assert.equal(readSceneView({ [VIEW_FIELD]: '{"passthrough":"yes"}' }), null);
    assert.equal(writeSceneView({ passthrough: false }), '{"passthrough":false}');
    assert.deepEqual(readSceneView({ [VIEW_FIELD]: '{"projection":"fisheye-sbs","fov":200}' }), { projection: "fisheye-sbs", fov: 200 });
    assert.equal(readSceneView({ [VIEW_FIELD]: '{"fov":9000}' }), null);
  });

  it("writes JSON, or null (remove the field) when nothing is left", () => {
    assert.equal(writeSceneView({ projection: "flat-sbs" }), '{"projection":"flat-sbs"}');
    assert.equal(writeSceneView({}), null);
  });

  it("the scene detail carries it", () => {
    assert.deepEqual(toDetail({ id: "1", custom_fields: { [VIEW_FIELD]: '{"projection":"180-mono"}' } }).view, { projection: "180-mono" });
    assert.equal(toDetail({ id: "1" }).view, null);
  });

  it("the writer saves quick changes once, and at once on flush", async () => {
    const saved: (string | null)[] = [];
    const w = new SceneViewWriter(async (v) => void saved.push(v), 20);
    w.set({ projection: "flat-sbs" });
    w.set({ projection: "180-sbs" });
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(saved, ['{"projection":"180-sbs"}']);
    w.set({});
    await w.flush();
    assert.deepEqual(saved, ['{"projection":"180-sbs"}', null]);
    await w.flush();
    assert.equal(saved.length, 2, "nothing pending: no write");
  });

  it("a failed write is logged, not thrown", async () => {
    const logged: unknown[] = [];
    const w = new SceneViewWriter(async () => Promise.reject(new Error("offline")), 10, (...a) => logged.push(a));
    w.set({ projection: "flat" });
    await w.flush();
    assert.equal(logged.length, 1);
  });

  it("the source sets or removes only this field (a partial update)", async () => {
    const sent: Record<string, unknown>[] = [];
    const fetchImpl = (async (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body).variables.input);
      return { ok: true, status: 200, json: async () => ({ data: { sceneUpdate: { id: "5" } } }) };
    }) as unknown as typeof fetch;
    const src = stashSceneSource({ fetchImpl });
    await src.saveSceneField("5", VIEW_FIELD, '{"projection":"flat"}');
    await src.saveSceneField("5", VIEW_FIELD, null);
    assert.deepEqual(sent, [
      { id: "5", custom_fields: { partial: { webxr_view: '{"projection":"flat"}' } } },
      { id: "5", custom_fields: { remove: ["webxr_view"] } },
    ]);
  });
});
