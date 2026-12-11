// Builds two iife bundles:
//
//   plugin/assets/webxr-three.js  three.js + the immersive app (src/xr/chunk.ts),
//     loaded lazily by a script tag when the Enter VR dialog opens, so stash's
//     ordinary pages never pay for three.js. Built first: the main bundle gets
//     its content hash for cache busting.
//   plugin/webxr.js  src/index.tsx, the plugin: navbar button, Enter VR dialog,
//     the window.stashXR contract and the hand-off to stash's player. React
//     comes from window.PluginApi at runtime and is never bundled.
import * as esbuild from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const watch = process.argv.includes("--watch");
const CHUNK_OUT = "plugin/assets/webxr-three.js";

const chunkOptions = {
  entryPoints: ["src/xr/chunk.ts"],
  outfile: CHUNK_OUT,
  bundle: true,
  format: "iife",
  target: "es2020",
  minify: true,
  legalComments: "none",
  logLevel: "info",
};

function mainOptions(chunkVersion) {
  return {
    entryPoints: ["src/index.tsx"],
    outfile: "plugin/webxr.js",
    bundle: true,
    format: "iife",
    target: "es2020",
    jsxFactory: "React.createElement",
    jsxFragment: "React.Fragment",
    inject: ["src/ui/react-shim.ts"],
    define: { __WEBXR_CHUNK_VERSION__: JSON.stringify(chunkVersion) },
    legalComments: "none",
    logLevel: "info",
  };
}

await esbuild.build(chunkOptions);
const chunkVersion = createHash("sha256").update(readFileSync(CHUNK_OUT)).digest("hex").slice(0, 12);

if (watch) {
  // the chunk is built once; restart the watcher after changing it
  const ctx = await esbuild.context(mainOptions(chunkVersion));
  await ctx.watch();
} else {
  await esbuild.build(mainOptions(chunkVersion));
}
