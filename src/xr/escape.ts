// Ways out of a session that always work, whatever the headset shows:
// - the first viewer pose must arrive within a few seconds, else the session
//   is ended (a desktop browser with an emulator or a disconnected runtime
//   can start a session that never shows anything);
// - Escape on the page ends it (desktop: the page keeps keyboard focus);
// - the tab going hidden ends it (the user switched away);
// - a visible "Exit VR" bar on the page (installed by the launcher).
// The XR session's own visibilitychange is NOT a reason: on the Pico it goes
// hidden while the system menu is open, and the user comes back.
// Pure apart from the injected document and timers; tested with fakes.

export interface DocLike {
  visibilityState?: string;
  addEventListener(type: string, fn: (e: { key?: string }) => void): void;
  removeEventListener(type: string, fn: (e: { key?: string }) => void): void;
}

export interface TimersLike {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export const FIRST_POSE_MS = 6000;

export interface Watchdog {
  /** a frame with a viewer pose arrived: stop waiting */
  posed(): void;
  cancel(): void;
}

export function firstPoseWatchdog(timers: TimersLike, onTimeout: () => void, ms = FIRST_POSE_MS): Watchdog {
  let id: unknown = timers.setTimeout(() => {
    id = undefined;
    onTimeout();
  }, ms);
  const stop = () => {
    if (id !== undefined) timers.clearTimeout(id);
    id = undefined;
  };
  return { posed: stop, cancel: stop };
}

/** ends the session on Escape or when the page is hidden; returns uninstall */
export function installPageExits(doc: DocLike, end: (why: string) => void): () => void {
  const onKey = (e: { key?: string }) => {
    if (e.key === "Escape") end("Escape");
  };
  const onVis = () => {
    if (doc.visibilityState === "hidden") end("page hidden");
  };
  doc.addEventListener("keydown", onKey);
  doc.addEventListener("visibilitychange", onVis);
  return () => {
    doc.removeEventListener("keydown", onKey);
    doc.removeEventListener("visibilitychange", onVis);
  };
}
