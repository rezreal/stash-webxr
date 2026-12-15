// Enter VR: requests the immersive session (first thing in the click, which
// requestSession's user-activation rule demands), loads the three.js chunk
// (normally preloaded when the dialog opened) and starts the app; scenes
// play inside the session. One session at a time.
import type { StashXRControl } from "./contract.ts";
import { clearOverlays, showInVrBar, showNotice } from "./play/overlay.ts";
import { installPageExits } from "./xr/escape.ts";
import { DEFAULT_SETTINGS, type WebXRSettings } from "./settings.ts";
import { stashSceneSource } from "./stash/scenes.ts";
import type { RunningApp, XRMode } from "./xr/api.ts";
import { OPTIONAL_FEATURES, saveFacts, supportedModes, type CapabilityRow } from "./xr/capabilities.ts";
import { loadChunk } from "./xr/loader.ts";

let control: StashXRControl | null = null;
let running: RunningApp | null = null;
let starting = false;
/** the plugin settings as the navbar button last read them, for sessions from stashXR.enter() */
let pageSettings: WebXRSettings | null = null;
let last: { settings: WebXRSettings; probeRows: CapabilityRow[]; mode: XRMode } | null = null;
const listeners = new Set<() => void>();

export function setControl(c: StashXRControl): void {
  control = c;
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

/**
 * focusOnly: started by window.stashXR.enter() for another plugin's video:
 * the library never shows (see StartOptions.focusOnly).
 *
 * arCapable (the dialog's probe saw immersive-ar): Enter VR asks for an AR
 * session too, showing the hall, so the console's Passthrough button can
 * switch to the real room and back without a new session. If the browser
 * refuses it, a VR session as before.
 */
export async function enterVR(settings: WebXRSettings, probeRows: CapabilityRow[], mode: XRMode = "immersive-vr", focusOnly = false, arCapable = false): Promise<void> {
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
  // still inside the click: an audio context made now may play (spatial sound)
  const audio = focusOnly ? null : newAudioContext();
  try {
    const look = mode === "immersive-ar" ? "passthrough" : "hall";
    if (mode === "immersive-vr" && arCapable && !focusOnly) {
      try {
        session = await xr.requestSession("immersive-ar", { optionalFeatures: [...OPTIONAL_FEATURES] });
        mode = "immersive-ar";
      } catch (err) {
        console.warn("[webxr] AR session refused, entering VR", err);
      }
    }
    session ??= await xr.requestSession(mode, { optionalFeatures: [...OPTIONAL_FEATURES] });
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
    const app = await chunk.startApp({
      session,
      mode,
      passthrough: look === "passthrough",
      focusOnly,
      settings,
      control,
      source: stashSceneSource(),
      audio,
      probeRows,
      onFacts: (f) => saveFacts(globalThis.localStorage, f),
      onFail: (message) => showNotice(message),
    });
    running = app;
    void app.ended.then(() => {
      running = null;
      changed();
    });
  } catch (err) {
    void audio?.close().catch(() => undefined);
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

function newAudioContext(): AudioContext | null {
  try {
    const ctx = new AudioContext();
    void ctx.resume().catch(() => undefined);
    return ctx;
  } catch (err) {
    console.warn("[webxr] no audio context: scenes play their sound as recorded", err);
    return null;
  }
}
