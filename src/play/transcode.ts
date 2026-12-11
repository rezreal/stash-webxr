// stash's transcode streams (sceneStreams): which one to fall back to, and
// how to start it at a time. stash transcodes live, so a transcode cannot
// seek by currentTime: its URL takes `start=<seconds>` and the element's
// clock then starts at 0 there (the element's time + the offset = the
// file's time). Pure.
import type { SceneStream } from "../stash/scenes.ts";

/** an MP4 (H.264) transcode first, then WebM; never the direct stream itself */
export function pickTranscode(streams: SceneStream[], direct: string): SceneStream | null {
  const other = streams.filter((s) => s.url && s.url !== direct && !/direct/i.test(s.label));
  const kind = (rx: RegExp) => other.filter((s) => rx.test(`${s.mime} ${s.label} ${s.url}`));
  const mp4 = kind(/mp4/i);
  // the "Standard" / lower resolutions transcode faster than the original size
  const prefer = (list: SceneStream[]) => list.find((s) => /standard|720/i.test(s.label)) ?? list[0];
  return prefer(mp4) ?? prefer(kind(/webm/i)) ?? null;
}

/** the transcode URL started at `startSec` (whole seconds; 0 = from the beginning) */
export function transcodeUrl(url: string, startSec: number): string {
  const t = Math.max(0, Math.floor(startSec || 0));
  const hash = url.indexOf("#");
  const base = hash >= 0 ? url.slice(0, hash) : url;
  const [path, query = ""] = base.split("?", 2) as [string, string?];
  const params = query.split("&").filter((p) => p && !p.startsWith("start="));
  if (t > 0) params.push(`start=${t}`);
  return params.length ? `${path}?${params.join("&")}` : path;
}

/** how far a mirror may drift from the page's video before it restarts the transcode there */
export const MIRROR_MAX_DRIFT = 2;
/** and not more often than this */
export const MIRROR_MIN_RESTART_MS = 4000;

export type MirrorStep = { kind: "restart"; startSec: number } | { kind: "play" } | { kind: "pause" } | { kind: "none" };

/**
 * What a transcode mirror should do to follow the page's video: restart at
 * the page's time when it drifted (a seek on the page, or the mirror lagging),
 * otherwise play / pause along.
 */
export function mirrorStep(o: {
  pageTime: number;
  pagePaused: boolean;
  mirrorTime: number;
  mirrorPaused: boolean;
  /** the offset the mirror's transcode started at */
  offset: number;
  /** ms since the last restart */
  sinceRestartMs: number;
  started: boolean;
}): MirrorStep {
  const fileTime = o.offset + o.mirrorTime;
  if (!o.started) return { kind: "restart", startSec: o.pageTime };
  if (Math.abs(o.pageTime - fileTime) > MIRROR_MAX_DRIFT && o.sinceRestartMs >= MIRROR_MIN_RESTART_MS) return { kind: "restart", startSec: o.pageTime };
  if (o.pagePaused !== o.mirrorPaused) return { kind: o.pagePaused ? "pause" : "play" };
  return { kind: "none" };
}

/** a direct-stream mirror seeks (it can, unlike a live transcode) when it drifts this far */
export const DIRECT_MAX_DRIFT = 0.4;
export const DIRECT_MIN_SEEK_MS = 1000;

export type DirectStep = { kind: "seek"; sec: number } | { kind: "play" } | { kind: "pause" } | { kind: "none" };

/** what a mirror on the page's own stream does to follow the page's video */
export function directMirrorStep(o: { pageTime: number; pagePaused: boolean; mirrorTime: number; mirrorPaused: boolean; sinceSeekMs: number }): DirectStep {
  // a paused page: hold the same frame exactly
  const maxDrift = o.pagePaused ? 0.05 : DIRECT_MAX_DRIFT;
  if (Math.abs(o.pageTime - o.mirrorTime) > maxDrift && o.sinceSeekMs >= DIRECT_MIN_SEEK_MS) return { kind: "seek", sec: o.pageTime };
  if (o.pagePaused !== o.mirrorPaused) return { kind: o.pagePaused ? "pause" : "play" };
  return { kind: "none" };
}
