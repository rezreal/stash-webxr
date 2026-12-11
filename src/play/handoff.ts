// Play in VR -> stash's own scene player, fullscreen.
//
// Why stash's player and not a bare <video> of the stream: Toy Sync,
// Skilltree and the spiral visualizer all hook that player (video.js on the
// scene page), so they keep working; stash also keeps tracking resume time
// and play counts. Fullscreening its <video> element (the default) is what
// headset browsers hand to their native VR video player, where the user
// picks SBS / 180°.
//
// Order: navigate to the scene page while still inside the XR select event,
// end the session, wait for the player, then request fullscreen and play.
// requestFullscreen() needs user activation; whether an XR select grants it
// (and whether it is still valid by then) is browser-specific and
// unverified on the Pico, so a refusal falls back to a big "Play fullscreen"
// button on the page - one more click with the browser's pointer.
//
// Spiral Visualizer (audio-only scenes): its visuals are drawn over the
// player, which a headset's native player never shows. When it is installed
// (window.stashSpiralViz, version >= 2) and showing for this scene,
// startVr({ stereo }) plays its visuals as a real fullscreen video instead
// (sbs or sbs180) and keeps the scene's audio playing; false or a refused
// fullscreen falls back as above.
//
// DOM access goes through HandoffEnv, so this is tested with fakes.
import type { FullscreenMode, SpiralStereo } from "../settings.ts";

export interface VideoLike {
  currentSrc?: string;
  src?: string;
  readyState?: number;
  currentTime: number;
  paused?: boolean;
  play?(): Promise<void> | void;
  requestFullscreen?(): Promise<void> | void;
  webkitEnterFullscreen?(): void;
}

export interface PlayerLike {
  play?(): Promise<void> | void;
  currentTime?(t?: number): number;
  requestFullscreen?(): Promise<void> | void;
}

/** window.stashSpiralViz, as much as we use (Spiral Visualizer 0.4+) */
export interface SpiralLike {
  version: number;
  status(): { active: boolean; sceneId: string | null; vr: boolean };
  startVr(opts?: { stereo?: "off" | "sbs" | "sbs180" }): boolean;
}

export interface HandoffEnv {
  navigate(path: string): void;
  endSession(): Promise<void>;
  findVideo(): VideoLike | null;
  findPlayer(): PlayerLike | null;
  /** the fallback: a button on the page whose click runs `go` (a fresh user activation) */
  showPlayButton(go: () => Promise<void>): void;
  sleep(ms: number): Promise<void>;
  now(): number;
  log?(...a: unknown[]): void;
  /** window.stashSpiralViz when installed */
  spiral?(): SpiralLike | null | undefined;
}

export interface HandoffOptions {
  mode: FullscreenMode;
  /** how Spiral Visualizer's VR video is asked for; off = never use it */
  spiralStereo: SpiralStereo;
}

/** how long to wait for the spiral to show on the new scene page */
export const SPIRAL_WAIT_MS = 1500;
/** how long startVr gets to report its video up */
export const SPIRAL_VR_MS = 1500;

export type HandoffResult = "fullscreen" | "playing" | "spiral" | "fallback" | "no-player";

/** stash's scene route; autoplay and t are stash's own query parameters */
export function scenePath(sceneId: string, startSec: number): string {
  const t = Math.floor(startSec);
  return `/scenes/${encodeURIComponent(sceneId)}?autoplay=true${t >= 1 ? `&t=${t}` : ""}`;
}

/** the player's <video> plays this scene (stash streams from .../scene/<id>/stream...) */
export function isSceneVideo(v: VideoLike, sceneId: string): boolean {
  const src = v.currentSrc || v.src || "";
  return src.includes(`/scene/${sceneId}/stream`);
}

export async function waitFor<T>(env: Pick<HandoffEnv, "sleep" | "now">, get: () => T | null | undefined, timeoutMs: number, stepMs = 100): Promise<T | null> {
  const until = env.now() + timeoutMs;
  for (;;) {
    const v = get();
    if (v) return v;
    if (env.now() >= until) return null;
    await env.sleep(stepMs);
  }
}

async function withTimeout(p: Promise<void>, ms: number, env: Pick<HandoffEnv, "sleep">): Promise<void> {
  await Promise.race([p.catch(() => undefined), env.sleep(ms)]);
}

async function requestFullscreen(mode: FullscreenMode, video: VideoLike, player: PlayerLike | null): Promise<void> {
  if (mode === "none") return;
  if (mode === "player" && player?.requestFullscreen) {
    await player.requestFullscreen();
    return;
  }
  if (video.requestFullscreen) await video.requestFullscreen();
  else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
  else throw new Error("no fullscreen API");
}

async function play(video: VideoLike, player: PlayerLike | null): Promise<void> {
  if (player?.play) await player.play();
  else await video.play?.();
}

function spiralFor(env: HandoffEnv, sceneId: string): SpiralLike | null {
  try {
    const sp = env.spiral?.();
    if (!sp || typeof sp.version !== "number" || sp.version < 2 || typeof sp.startVr !== "function") return null;
    const st = sp.status();
    return st.active && (st.sceneId === null || st.sceneId === sceneId) ? sp : null;
  } catch {
    return null;
  }
}

/** spiral's VR video: "spiral" when up, "fallback" when it needs a click, null when not used */
async function trySpiral(env: HandoffEnv, sceneId: string, stereo: SpiralStereo, video: VideoLike): Promise<HandoffResult | null> {
  if (stereo === "off" || !env.spiral?.()) return null;
  const sp = await waitFor(env, () => spiralFor(env, sceneId), SPIRAL_WAIT_MS);
  if (!sp) return null;
  const log = env.log ?? (() => undefined);
  try {
    await play(video, env.findPlayer());
  } catch (err) {
    log("[webxr] play() failed", err);
  }
  let started = false;
  try {
    started = sp.startVr({ stereo });
  } catch (err) {
    log("[webxr] spiral startVr failed", err);
  }
  if (!started) return null;
  if (await waitFor(env, () => (sp.status().vr ? true : null), SPIRAL_VR_MS)) return "spiral";
  // started but its fullscreen was refused (no user activation left): a click retries
  env.showPlayButton(async () => {
    if (!sp.startVr({ stereo })) throw new Error("spiral visuals are not showing");
  });
  return "fallback";
}

export async function handOff(env: HandoffEnv, sceneId: string, startSec: number, opts: HandoffOptions): Promise<HandoffResult> {
  const mode = opts.mode;
  const log = env.log ?? (() => undefined);
  env.navigate(scenePath(sceneId, startSec));
  await withTimeout(env.endSession(), 3000, env);

  // the page may still show another scene's player for a moment
  const video =
    (await waitFor(env, () => {
      const v = env.findVideo();
      return v && isSceneVideo(v, sceneId) ? v : null;
    }, 8000)) ?? env.findVideo();
  if (!video) {
    log("[webxr] no scene player appeared");
    return "no-player";
  }

  const spiral = await trySpiral(env, sceneId, opts.spiralStereo, video);
  if (spiral) return spiral;

  const go = async (): Promise<void> => {
    const player = env.findPlayer();
    await requestFullscreen(mode, video, player);
    try {
      await play(video, player);
    } catch (err) {
      // stash's autoplay may already be playing, or the browser wants a gesture: fullscreen still stands
      log("[webxr] play() failed", err);
    }
  };

  try {
    await go();
  } catch (err) {
    log("[webxr] fullscreen was refused, offering a button", err);
    env.showPlayButton(go);
    return "fallback";
  }

  // stash's ?t= should have seeked; if the player ignored it, seek through video.js
  if (startSec >= 1) {
    const ready = await waitFor(env, () => ((video.readyState ?? 0) >= 1 ? video : null), 5000);
    const player = env.findPlayer();
    const now = player?.currentTime ? player.currentTime() : video.currentTime;
    if (ready && Math.abs(now - startSec) > 3) {
      if (player?.currentTime) player.currentTime(startSec);
      else video.currentTime = startSec;
    }
  }
  return mode === "none" ? "playing" : "fullscreen";
}
