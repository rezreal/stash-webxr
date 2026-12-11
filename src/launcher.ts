// Enter VR: requests the immersive session (first thing in the click, which
// requestSession's user-activation rule demands), loads the three.js chunk
// (normally preloaded when the dialog opened), starts the app, and wires
// Play to the hand-off. One session at a time.
import type { StashXRControl } from "./contract.ts";
import { handOff, type HandoffEnv, type PlayerLike, type SpiralLike, type VideoLike } from "./play/handoff.ts";
import { clearOverlays, offerBackToVR, showInVrBar, showNotice, showPlayButton } from "./play/overlay.ts";
import { installPageExits } from "./xr/escape.ts";
import { DEFAULT_SETTINGS, type WebXRSettings } from "./settings.ts";
import { stashSceneSource } from "./stash/scenes.ts";
import { stashUrl } from "./stash/url.ts";
import { pluginApi, type History } from "./ui/pluginApi.ts";
import type { RunningApp, XRMode } from "./xr/api.ts";
import { OPTIONAL_FEATURES, saveFacts, supportedModes, type CapabilityRow } from "./xr/capabilities.ts";
import { loadChunk } from "./xr/loader.ts";

const VIDEO_PLAYER_ID = "VideoJsPlayer";

let control: StashXRControl | null = null;
let history: History | null = null;
let running: RunningApp | null = null;
let starting = false;
/** the plugin settings as the navbar button last read them, for sessions from stashXR.enter() */
let pageSettings: WebXRSettings | null = null;
let last: { settings: WebXRSettings; probeRows: CapabilityRow[]; mode: XRMode } | null = null;
const listeners = new Set<() => void>();

export function setControl(c: StashXRControl): void {
  control = c;
}

/** stash's router history, captured by the navbar button (a component, so it can use the hook) */
export function setHistory(h: History | null): void {
  history = h;
}

export function setSettings(s: WebXRSettings): void {
  pageSettings = s;
}

export function vrActive(): boolean {
  return running !== null || starting;
}

/** for the dialog: re-render when a session starts or ends */
export function onVrChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

function changed(): void {
  for (const l of [...listeners]) l();
}

function navigate(path: string): void {
  if (history) history.push(path);
  else location.assign(stashUrl(path));
}

function findRoot(): (Element & { player?: unknown }) | null {
  return document.getElementById(VIDEO_PLAYER_ID);
}

function findPlayer(): PlayerLike | null {
  const own = findRoot()?.player;
  if (own && typeof (own as PlayerLike).currentTime === "function") return own as PlayerLike;
  try {
    const p = pluginApi()?.utils?.InteractiveUtils?.getPlayer?.();
    if (p && typeof (p as PlayerLike).currentTime === "function") return p as PlayerLike;
  } catch {
    // no player yet
  }
  return null;
}

function handoffEnv(app: RunningApp): HandoffEnv {
  return {
    navigate,
    endSession: () => app.end(),
    findVideo: () => (findRoot()?.querySelector("video") as VideoLike | null) ?? null,
    findPlayer,
    showPlayButton,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => Date.now(),
    log: (...a) => console.warn(...a),
    spiral: () => (window as unknown as { stashSpiralViz?: SpiralLike }).stashSpiralViz,
  };
}

/**
 * focusOnly: started by window.stashXR.enter() for another plugin's video:
 * the library never shows (see StartOptions.focusOnly).
 */
export async function enterVR(settings: WebXRSettings, probeRows: CapabilityRow[], mode: XRMode = "immersive-vr", focusOnly = false): Promise<void> {
  if (running || starting) return;
  if (!control) throw new Error("webxr: not initialised");
  const xr = navigator.xr;
  if (!xr) throw new Error("This browser has no WebXR (navigator.xr).");
  starting = true;
  changed();
  if (!focusOnly) last = { settings, probeRows, mode };
  clearOverlays();
  let session: XRSession | undefined;
  let cleanupExits: (() => void) | undefined;
  try {
    session = await xr.requestSession(mode, { optionalFeatures: [...OPTIONAL_FEATURES] });
    // ways out exist from the first moment, before anything can go wrong
    const s = session;
    const endNow = () => void s.end().catch(() => undefined);
    const removeBar = showInVrBar(endNow);
    const removeKeys = installPageExits(document, endNow);
    cleanupExits = () => {
      removeBar();
      removeKeys();
    };
    s.addEventListener("end", () => cleanupExits?.(), { once: true });
    const chunk = await loadChunk();
    let appRef: RunningApp | null = null;
    const app = await chunk.startApp({
      session,
      mode,
      focusOnly,
      settings,
      control,
      source: stashSceneSource(),
      probeRows,
      onFacts: (f) => saveFacts(globalThis.localStorage, f),
      onFail: (message) => showNotice(message),
      onPlay: (sceneId, startSec) => {
        if (!appRef) return;
        void handOff(handoffEnv(appRef), sceneId, startSec, { mode: settings.fullscreen, spiralStereo: settings.spiralVr })
          .then((result) => {
            if (result !== "no-player") offerBackToVR(reenter);
          })
          .catch((err) => console.error("[webxr] hand-off failed", err));
      },
    });
    appRef = app;
    running = app;
    void app.ended.then(() => {
      running = null;
      changed();
    });
  } catch (err) {
    cleanupExits?.();
    if (session) await session.end().catch(() => undefined);
    throw err;
  } finally {
    starting = false;
    changed();
  }
}

/**
 * window.stashXR.enter(): requestSession comes first in the caller's click
 * (enterVR awaits nothing before it). A session already running counts.
 */
export async function enterForContract(mode: "vr" | "ar"): Promise<boolean> {
  if (running) return true;
  if (starting) return false;
  try {
    await enterVR(pageSettings ?? last?.settings ?? DEFAULT_SETTINGS, last?.probeRows ?? [], mode === "ar" ? "immersive-ar" : "immersive-vr", true);
    return running !== null;
  } catch (err) {
    console.warn("[webxr] stashXR.enter refused", err);
    return false;
  }
}

export function supportsForContract(): Promise<{ vr: boolean; ar: boolean }> {
  return supportedModes({ isSecureContext: window.isSecureContext, xr: navigator.xr, scope: {} });
}

/** "Back to VR" after a scene: same settings as last time */
function reenter(): void {
  if (!last) return;
  enterVR(last.settings, last.probeRows, last.mode).catch((err) => {
    console.error("[webxr] could not re-enter VR", err);
    alert(`Could not enter VR: ${err instanceof Error ? err.message : String(err)}`);
  });
}
