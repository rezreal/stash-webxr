import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CHUNK_GLOBAL } from "../../src/xr/api.ts";
import { chunkUrl } from "../../src/xr/assets.ts";
import { createChunkLoader, type ScriptHost } from "../../src/xr/loader.ts";

function host(onAppend: (el: { src: string; fire(t: "load" | "error"): void }) => void): ScriptHost {
  return {
    createElement() {
      const handlers: Record<string, () => void> = {};
      const el = {
        src: "",
        async: false,
        addEventListener: (t: string, fn: () => void) => void (handlers[t] = fn),
        fire: (t: "load" | "error") => handlers[t]?.(),
      };
      return el;
    },
    head: { appendChild: (el: unknown) => onAppend(el as never) },
  };
}

describe("chunk loader", () => {
  it("serves the chunk from the plugin's assets, cache-busted", () => {
    assert.equal(chunkUrl("https://h/stash/", "abc"), "https://h/stash/plugin/webxr/assets/webxr-three.js?v=abc");
  });

  it("loads once, shares the promise, retries after a failure", async () => {
    const scope: Record<string, unknown> = {};
    let appended = 0;
    let fail = true;
    const load = createChunkLoader({
      url: "x.js",
      scope,
      host: host((el) => {
        appended++;
        queueMicrotask(() => {
          if (fail) el.fire("error");
          else {
            scope[CHUNK_GLOBAL] = { startApp: async () => ({}) };
            el.fire("load");
          }
        });
      }),
    });
    await assert.rejects(load(), /could not load x\.js/);
    fail = false;
    const [a, b] = await Promise.all([load(), load()]);
    assert.equal(a, b);
    assert.equal(appended, 2);
    await load();
    assert.equal(appended, 2, "cached on the global");
  });
});
