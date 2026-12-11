// Entry of the separately built, lazily loaded chunk
// plugin/assets/webxr-three.js: three.js plus the immersive app (~600 KB
// minified). esbuild's iife output can't code-split, so the main bundle
// loads this file with a script tag (loader.ts) when the Enter VR dialog
// opens; this file only publishes what it needs on window.
import { CHUNK_GLOBAL, type WebXRChunk } from "./api.ts";
import { startApp } from "./app.ts";

const chunk: WebXRChunk = { startApp };
(window as unknown as Record<string, unknown>)[CHUNK_GLOBAL] = chunk;
