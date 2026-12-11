// Where the three.js chunk is served. Stash serves the manifest's
// `ui.assets` mapping (`/: assets` -> plugin/assets/) at
// <base>plugin/<id>/assets/..., resolved against stash's <base href> so a
// reverse-proxy prefix keeps working. plugin/webxr.yml must map it:
//
//   ui:
//     assets:
//       /: assets

import { PLUGIN_ID } from "../ui/pluginApi.ts";
import { stashUrl } from "../stash/url.ts";

export const CHUNK_FILE = "webxr-three.js";

declare const __WEBXR_CHUNK_VERSION__: string | undefined;

/** the chunk's content hash from the build, "dev" outside a bundle */
export function chunkVersion(): string {
  return typeof __WEBXR_CHUNK_VERSION__ === "string" && __WEBXR_CHUNK_VERSION__ !== "" ? __WEBXR_CHUNK_VERSION__ : "dev";
}

/** Absolute URL of the chunk; ?v= busts browser caches when the chunk changes. */
export function chunkUrl(baseUrl?: string, version: string = chunkVersion()): string {
  return stashUrl(`plugin/${PLUGIN_ID}/assets/${CHUNK_FILE}`, baseUrl) + `?v=${encodeURIComponent(version)}`;
}
