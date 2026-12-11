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
// DOM access goes through HandoffEnv, so this is tested with fakes.
import type { FullscreenMode } from "../settings.ts";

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
}

export type HandoffResult = "fullscreen" | "playing" | "fallback" | "no-player";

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

export async function handOff(env: HandoffEnv, sceneId: string, startSec: number, mode: FullscreenMode): Promise<HandoffResult> {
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
