import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CHROMA, KEY_FRAGMENT, activeKey, chromaFromBar, chromaToBar, guessKey, hexRgb, keyColorLabel, nextKeyColor, nextKeyMode } from "../../src/play/keying.ts";
import { VIEW_FIELD, readSceneView, writeSceneView } from "../../src/play/sceneView.ts";

describe("passthrough cut-outs", () => {
  it("an _alpha fisheye file is alpha packed; nothing else is guessed", () => {
    const n = (name: string) => ({ names: [name], tags: [] });
    assert.equal(guessKey(n("Scene_8K_FISHEYE190_alpha.mp4"), "fisheye-sbs"), "alpha");
    assert.equal(guessKey(n("Scene_ALPHA_MKX200.mp4"), "fisheye-sbs"), "alpha");
    assert.equal(guessKey(n("Scene_alpha.mp4"), "180-sbs"), "none", "DeoVR: alpha packing is fisheye only");
    assert.equal(guessKey(n("Alphaville_FISHEYE190.mp4"), "fisheye-sbs"), "none");
    assert.equal(guessKey({ names: ["x.mp4"], tags: ["Alpha"] }, "fisheye-sbs"), "alpha");
  });

  it("cuts only while passthrough shows, and alpha only on fisheye", () => {
    assert.equal(activeKey("alpha", "fisheye-sbs", true), "alpha");
    assert.equal(activeKey("alpha", "fisheye-sbs", false), "none");
    assert.equal(activeKey("alpha", "180-sbs", true), "none");
    assert.equal(activeKey("chroma", "flat", true), "chroma");
    assert.equal(activeKey("chroma", "flat", false), "none");
  });

  it("cycles modes and screen colors; sliders map onto their ranges", () => {
    assert.deepEqual([nextKeyMode("none"), nextKeyMode("alpha"), nextKeyMode("chroma")], ["alpha", "chroma", "none"]);
    assert.equal(nextKeyColor("#2BE640"), "#00b140");
    assert.equal(nextKeyColor("#0047bb"), "#2be640");
    assert.equal(nextKeyColor("#123456"), "#2be640");
    assert.equal(keyColorLabel("#0047BB"), "Blue");
    assert.equal(chromaFromBar("similarity", 0.5), 0.3);
    assert.equal(chromaFromBar("spill", 2), 0.5);
    assert.equal(chromaToBar("smoothness", 0.15), 0.5);
    assert.deepEqual(hexRgb("#ff8000").map((x) => Math.round(x * 255)), [255, 128, 0]);
  });

  it("the shader reads the matte where the packers put it", () => {
    // left eye centred on the top edge's middle, right eye on the corner, 40 % of the eye
    assert.match(KEY_FRAGMENT, /fract\(mix\(vec2\(0\.5, 0\.0\), vec2\(0\.0, 0\.0\), eye\) \+ m \* vec2\(0\.2, 0\.4\)\)/);
    assert.match(KEY_FRAGMENT, /smoothstep\(0\.08, 0\.92/);
    assert.match(KEY_FRAGMENT, /#include <colorspace_fragment>/);
  });

  it("the scene keeps its cut-out and chroma settings", () => {
    const v = { key: "chroma" as const, chroma: { ...DEFAULT_CHROMA, color: "#0047bb" } };
    assert.deepEqual(readSceneView({ [VIEW_FIELD]: writeSceneView(v) }), v);
    assert.equal(readSceneView({ [VIEW_FIELD]: '{"key":"sideways"}' }), null);
    assert.equal(readSceneView({ [VIEW_FIELD]: '{"chroma":{"color":"green","similarity":0.2,"smoothness":0.1,"spill":0.1}}' }), null);
  });
});
