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
// Focus mode (optional members, feature detected): enter() / supports() start
// a session from another plugin's click, focusVideo() shows that plugin's
// page <video> alone (a dark void in VR, passthrough in AR), and hud() adds a
// canvas of its own under the video screen. Both are kept here, so they can
// be asked for before the session runs; the app reads them every frame.
// HUDs also show while the in-VR player plays a library scene (beside the
// console there, see play/focus.ts sideHudPlaces).
//
// Playback (optional members, feature detected): playback() / onPlayback()
// say which scene plays in the session and on which <video> element: the
// in-VR player's own element ("library") or, in focus mode, the page's
// element that carries the clock ("page"). Generic facts for any consumer
// that follows playback (a toy, a subtitle track, a stats plugin); the
// plugin does not know who listens.
//
// Gaze (optional, feature detected): gaze() says where on the video picture
// the viewer looks, polled once per frame (no events, no smoothing). x / y
// are px in the picture (one eye's for side-by-side / top-bottom), always
// inside it; looking beside it, they are the nearest edge point and
// outsideDeg how far beside, as an angle so it reads the same on a flat
// screen, 180°, fisheye and at any zoom (always 0 on 360°). It follows the
// real projection and zoom, not screen()'s stand-in plane.
//
// Palette (optional, feature detected): palette() gives the colors the
// console is drawn with in this session (stash's theme or the clinical
// look), so a HUD can paint itself to match.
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
  /** what the panel shows; absent = "console" */
  content?: "console" | "video";
  /** content "video": the part of the video FRAME (source px, top-left origin) the viewport shows */
  frameRect?: Rect;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type EnterMode = "vr" | "ar";

export interface FocusVideoOptions {
  /** read every frame: the page's player may swap its element */
  video: () => HTMLVideoElement | null;
  /** for the projection guess and the per-scene override */
  sceneId: string;
}

export interface HudOptions {
  placement?: "below";
  /** apparent width in metres, default 1.6 */
  widthM?: number;
}

export interface HudHandle {
  /** the canvas changed: upload it again (nothing is uploaded otherwise) */
  update(): void;
  /** trigger / pinch on the quad, in canvas px; returns unsubscribe */
  onSelect(cb: (x: number, y: number) => void): () => void;
  remove(): void;
}

export const HUD_DEFAULT_WIDTH_M = 1.6;

/**
 * What plays in the session. `video` carries the real clock (currentTime,
 * paused, ended, seeking, readyState, playbackRate): never a mirror or a
 * display copy. "library": the in-VR player's own element (this plugin
 * plays it; a consumer may set its playbackRate). "page": focus mode
 * showing another plugin's page <video>, which that page already drives.
 */
export interface StashXRPlayback {
  sceneId: string;
  video: HTMLVideoElement;
  source: "library" | "page";
}

export type PlaybackListener = (p: StashXRPlayback | null) => void;

/**
 * The colors of the running session's console ("#rrggbb"): stash's theme as
 * the page showed it when the session started, or the plugin's clinical
 * look. Text colors already read on `surface` (and onPrimary on primary).
 */
export interface StashXRPalette {
  source: "theme" | "clinical";
  /** dark surfaces, light text */
  dark: boolean;
  /** the console's background */
  surface: string;
  /** a button on it */
  surfaceAlt: string;
  /** the console's rim */
  edge: string;
  text: string;
  muted: string;
  primary: string;
  /** text on primary */
  onPrimary: string;
  accent: string;
  error: string;
}

/**
 * Where the viewer looks on the video picture. "head": the headset's
 * forward direction (the viewer pose); "eyes": a real eye-tracking ray,
 * reported only when the session gives one (none does today).
 */
export interface StashXRGaze {
  /** px in the video picture (side-by-side / top-bottom: the left eye's, top-left (0,0)), clamped to it */
  x: number;
  y: number;
  /** 0 on the picture; else the angle in degrees to its nearest edge point (x / y). Always 0 on 360° */
  outsideDeg: number;
  source: "head" | "eyes";
  /** performance.now() of the pose it comes from */
  at: number;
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
  /** request an immersive session; call inside a user gesture. false if refused or unsupported */
  enter?(opts?: { mode?: EnterMode }): Promise<boolean>;
  /** which modes this browser supports */
  supports?(): Promise<{ vr: boolean; ar: boolean }>;
  /** show the page's video alone (now, or once a session starts); returns release() */
  focusVideo?(opts: FocusVideoOptions): () => void;
  /** a canvas shown as a quad: under the video screen in focus mode, beside the console in library playback */
  hud?(canvas: HTMLCanvasElement, opts?: HudOptions): HudHandle;
  /** what plays in the session now (a fresh object per call); null when nothing does or outside a session */
  playback?(): StashXRPlayback | null;
  /** cb runs now with playback(), then on every change (scene, element, source; null when it ends); returns unsubscribe */
  onPlayback?(cb: PlaybackListener): () => void;
  /** the session's colors (a fresh object per call); null outside a session */
  palette?(): StashXRPalette | null;
  /** where the viewer looks on the video picture (a fresh object per call; poll per frame); null without a session or a video */
  gaze?(): StashXRGaze | null;
}

/** a HUD as the app sees it */
export interface HudEntry {
  readonly canvas: HTMLCanvasElement;
  readonly placement: "below";
  readonly widthM: number;
  /** bumped by update(); the app re-uploads when it differs from what it uploaded */
  readonly version: number;
  /** calls the onSelect listeners */
  select(x: number, y: number): void;
}

export interface StashXRHooks {
  enter(mode: EnterMode): Promise<boolean>;
  supports(): Promise<{ vr: boolean; ar: boolean }>;
}

/** what the immersive app uses to feed the contract */
export interface StashXRControl {
  readonly api: StashXR;
  setSession(session: XRSession | null, refSpace: XRReferenceSpace | null): void;
  setScreen(get: (() => StashXRScreen | null) | null): void;
  frame(frame: XRFrame, refSpace: XRReferenceSpace): void;
  /** enter() / supports() go here (the launcher) */
  setHooks(h: StashXRHooks): void;
  /** the current focusVideo() request, or null */
  focus(): FocusVideoOptions | null;
  /** the HUDs, oldest first */
  huds(): readonly HudEntry[];
  /** a focus request came or went, or a HUD was added or removed; returns unsubscribe */
  onFocusChange(cb: () => void): () => void;
  /** what plays now (null = nothing); listeners hear only real changes. Cleared with the session. */
  setPlayback(p: StashXRPlayback | null): void;
  /** the colors palette() reports; set before setSession, cleared with the session */
  setPalette(p: StashXRPalette | null): void;
  /** what gaze() reports, asked on each call; cleared with the session */
  setGaze(get: (() => StashXRGaze | null) | null): void;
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
  let gazeGetter: (() => StashXRGaze | null) | null = null;
  const sessionListeners = new Set<SessionListener>();
  const frameListeners = new Set<FrameListener>();
  let hooks: StashXRHooks | null = null;
  let focus: FocusVideoOptions | null = null;
  let huds: HudEntry[] = [];
  const focusListeners = new Set<() => void>();
  let palette: StashXRPalette | null = null;
  let playback: StashXRPlayback | null = null;
  const playbackListeners = new Set<PlaybackListener>();
  const copyPlayback = (p: StashXRPlayback | null): StashXRPlayback | null => (p ? { sceneId: p.sceneId, video: p.video, source: p.source } : null);
  const setPlayback = (p: StashXRPlayback | null) => {
    const next = p && session ? copyPlayback(p) : null;
    const same = next === playback || (next && playback && next.sceneId === playback.sceneId && next.video === playback.video && next.source === playback.source);
    if (same) return;
    playback = next;
    for (const l of [...playbackListeners]) safeCall(l, [copyPlayback(playback)], "playback", log);
  };
  const focusChanged = () => {
    for (const l of [...focusListeners]) safeCall(l, [], "focus", log);
  };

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
        ...(s.content ? { content: s.content } : {}),
        ...(s.frameRect ? { frameRect: { ...s.frameRect } } : {}),
      };
    },
    async enter(opts) {
      if (!hooks) return false;
      try {
        return await hooks.enter(opts?.mode === "ar" ? "ar" : "vr");
      } catch (err) {
        log("[webxr] stashXR enter failed", err);
        return false;
      }
    },
    async supports() {
      if (!hooks) return { vr: false, ar: false };
      try {
        return await hooks.supports();
      } catch {
        return { vr: false, ar: false };
      }
    },
    focusVideo(opts) {
      if (!opts || typeof opts.video !== "function") throw new TypeError("stashXR.focusVideo: video must be a function");
      // a copy, so the caller's object can change without moving the request
      const mine: FocusVideoOptions = { video: opts.video, sceneId: String(opts.sceneId ?? "") };
      focus = mine;
      focusChanged();
      return () => {
        if (focus !== mine) return;
        focus = null;
        focusChanged();
      };
    },
    hud(canvas, opts) {
      const w = opts?.widthM;
      const listeners = new Set<(x: number, y: number) => void>();
      let removed = false;
      const entry = {
        canvas,
        placement: "below" as const,
        widthM: typeof w === "number" && Number.isFinite(w) && w > 0 ? w : HUD_DEFAULT_WIDTH_M,
        version: 0,
        select(x: number, y: number) {
          for (const l of [...listeners]) safeCall(l, [x, y], "hud select", log);
        },
      };
      huds = [...huds, entry];
      focusChanged();
      return {
        update() {
          if (!removed) entry.version++;
        },
        onSelect(cb) {
          const e = (x: number, y: number) => cb(x, y);
          listeners.add(e);
          return () => void listeners.delete(e);
        },
        remove() {
          if (removed) return;
          removed = true;
          listeners.clear();
          huds = huds.filter((h) => h !== entry);
          focusChanged();
        },
      };
    },
    palette: () => (session && palette ? { ...palette } : null),
    gaze() {
      if (!session || !gazeGetter) return null;
      let g: StashXRGaze | null;
      try {
        g = gazeGetter();
      } catch (err) {
        log("[webxr] stashXR gaze failed", err);
        return null;
      }
      if (!g || ![g.x, g.y, g.outsideDeg, g.at].every(Number.isFinite)) return null;
      return { x: g.x, y: g.y, outsideDeg: g.outsideDeg, source: g.source === "eyes" ? "eyes" : "head", at: g.at };
    },
    playback: () => copyPlayback(playback),
    onPlayback(cb) {
      const entry: PlaybackListener = (p) => cb(p);
      playbackListeners.add(entry);
      safeCall(entry, [copyPlayback(playback)], "playback", log);
      return () => void playbackListeners.delete(entry);
    },
  };

  return {
    api,
    setSession(s, r) {
      if (s === session && r === refSpace) return;
      const changed = s !== session;
      // what played in the old session ended with it (before the session listeners hear of the end)
      if (changed) setPlayback(null);
      session = s;
      refSpace = s ? r : null;
      if (!s) {
        screenGetter = null;
        gazeGetter = null;
        palette = null;
      }
      if (changed) for (const l of [...sessionListeners]) safeCall(l, [s], "session", log);
    },
    setScreen(get) {
      screenGetter = get;
    },
    frame(f, r) {
      for (const l of [...frameListeners]) safeCall(l, [f, r], "frame", log);
    },
    setHooks(h) {
      hooks = h;
    },
    focus: () => focus,
    huds: () => huds,
    onFocusChange(cb) {
      const entry = () => cb();
      focusListeners.add(entry);
      return () => void focusListeners.delete(entry);
    },
    setPlayback,
    setPalette(p) {
      palette = p ? { ...p } : null;
    },
    setGaze(get) {
      gazeGetter = get;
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
