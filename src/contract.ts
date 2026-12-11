// window.stashXR: the contract other plugins (Skilltree's head-gaze source,
// anything else) use to follow this plugin's immersive session. Feature
// detected on their side: check window.stashXR, else wait for the window
// event "stashxr:ready".
//
// Conventions (WebXR's): right-handed, metres, +Y up, all in `refSpace`.
// screen() is the main panel: `origin` is its CENTRE, `right` / `up` are
// unit vectors along its width (left -> right) and height (bottom -> top),
// it faces the viewer along right x up, and it is flat. Outside a session
// it is null. `viewport` says what the panel shows, in px with (0,0) at its
// top-left. In the library that is the console (this plugin's own UI, a
// 2048 x 1152 canvas, not the stash page); while the in-VR player plays a
// scene it is the video screen and viewport is one eye's picture in video
// px (on 180° / 360° a stand-in plane ahead, see play/projection.ts). Matches Skilltree's
// "Contract with stash-webxr" (its README), including the optional eyeGaze
// seam this plugin does not provide yet.
//
// Pure (no DOM, no three.js): the immersive app drives it through the
// StashXRControl half.

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface StashXRScreen {
  origin: Vec3;
  right: Vec3;
  up: Vec3;
  widthM: number;
  heightM: number;
  /** what the panel shows, px; panel top-left = (0,0) */
  viewport?: { width: number; height: number };
}

export type SessionListener = (session: XRSession | null) => void;
export type FrameListener = (frame: XRFrame, refSpace: XRReferenceSpace) => void;

export interface StashXR {
  readonly version: 1;
  readonly session: XRSession | null;
  readonly refSpace: XRReferenceSpace | null;
  /** cb runs now with the current session (or null), then on every change; returns unsubscribe */
  onSession(cb: SessionListener): () => void;
  /** cb runs in every XR animation frame, before rendering; returns unsubscribe */
  onFrame(cb: FrameListener): () => void;
  /** the main panel's plane (the console, or the video screen while a scene plays), a fresh object per call; null outside a session */
  screen(): StashXRScreen | null;
  /** optional seam for real eye tracking (forward = -Z); not provided: WebXR has no eye-gaze API yet */
  eyeGaze?(frame: XRFrame, refSpace: XRReferenceSpace): XRPose | null;
}

/** what the immersive app uses to feed the contract */
export interface StashXRControl {
  readonly api: StashXR;
  setSession(session: XRSession | null, refSpace: XRReferenceSpace | null): void;
  setScreen(get: (() => StashXRScreen | null) | null): void;
  frame(frame: XRFrame, refSpace: XRReferenceSpace): void;
}

export const READY_EVENT = "stashxr:ready";

function safeCall<A extends unknown[]>(fn: (...args: A) => void, args: A, what: string, log: (...a: unknown[]) => void): void {
  try {
    fn(...args);
  } catch (err) {
    log(`[webxr] stashXR ${what} listener failed`, err);
  }
}

export function createStashXR(log: (...a: unknown[]) => void = console.error): StashXRControl {
  let session: XRSession | null = null;
  let refSpace: XRReferenceSpace | null = null;
  let screenGetter: (() => StashXRScreen | null) | null = null;
  const sessionListeners = new Set<SessionListener>();
  const frameListeners = new Set<FrameListener>();

  const api: StashXR = {
    version: 1,
    get session() {
      return session;
    },
    get refSpace() {
      return refSpace;
    },
    onSession(cb) {
      // a wrapper per subscription, so subscribing the same function twice works
      const entry: SessionListener = (s) => cb(s);
      sessionListeners.add(entry);
      safeCall(entry, [session], "session", log);
      return () => void sessionListeners.delete(entry);
    },
    onFrame(cb) {
      const entry: FrameListener = (f, r) => cb(f, r);
      frameListeners.add(entry);
      return () => void frameListeners.delete(entry);
    },
    screen() {
      if (!session || !screenGetter) return null;
      const s = screenGetter();
      if (!s) return null;
      return {
        origin: { ...s.origin },
        right: { ...s.right },
        up: { ...s.up },
        widthM: s.widthM,
        heightM: s.heightM,
        ...(s.viewport ? { viewport: { ...s.viewport } } : {}),
      };
    },
  };

  return {
    api,
    setSession(s, r) {
      if (s === session && r === refSpace) return;
      const changed = s !== session;
      session = s;
      refSpace = s ? r : null;
      if (!s) screenGetter = null;
      if (changed) for (const l of [...sessionListeners]) safeCall(l, [s], "session", log);
    },
    setScreen(get) {
      screenGetter = get;
    },
    frame(f, r) {
      for (const l of [...frameListeners]) safeCall(l, [f, r], "frame", log);
    },
  };
}

export interface WindowLike {
  stashXR?: StashXR;
  dispatchEvent(e: Event): boolean;
}

/**
 * Publishes the contract on window (once) and announces it with
 * "stashxr:ready" (detail: the api). Returns the control half; a second call
 * returns the first control.
 */
export function installStashXR(win: WindowLike, makeEvent: (api: StashXR) => Event, control = createStashXR()): StashXRControl {
  const existing = (win as { __stashXRControl?: StashXRControl }).__stashXRControl;
  if (existing) return existing;
  Object.defineProperty(win, "__stashXRControl", { value: control, configurable: true });
  win.stashXR = control.api;
  win.dispatchEvent(makeEvent(control.api));
  return control;
}
