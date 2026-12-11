// The "XR capabilities" readout on the Enter VR dialog and in VR's Info view.
// What a headset browser supports is only partly visible before a session:
// isSessionSupported() and the presence of API constructors. Which optional
// features were actually granted (local-floor, hand-tracking, ...) is only
// known once a session runs, so every session's facts are remembered in
// localStorage and shown the next time ("last session").
//
// Pure apart from the injected environment, so it is testable with fakes.

export interface CapabilityRow {
  label: string;
  value: string;
  /** true = good news, false = missing, undefined = neutral */
  ok?: boolean;
}

export interface XRLike {
  isSessionSupported?(mode: string): Promise<boolean>;
}

export interface CapabilityEnv {
  isSecureContext?: boolean;
  userAgent?: string;
  xr?: XRLike;
  /** globalThis, to look for XRWebGLBinding, XRMediaBinding, XRHand, ... */
  scope: Record<string, unknown>;
}

/** optional features the plugin asks for; none is required */
/** "layers": the media-layer fallback for a video with sound but no picture (xr/mediaLayer.ts) */
export const OPTIONAL_FEATURES = ["local-floor", "bounded-floor", "hand-tracking", "layers"] as const;

const API_NAMES: [string, string][] = [
  ["XRWebGLBinding", "WebXR Layers API (XRWebGLBinding)"],
  ["XRMediaBinding", "Media layers (XRMediaBinding)"],
  ["XRHand", "Hand input (XRHand)"],
  ["XRRay", "Hit test API (XRRay)"],
  ["XRLightProbe", "Lighting estimation (XRLightProbe)"],
];

async function supported(xr: XRLike, mode: string): Promise<string> {
  if (typeof xr.isSessionSupported !== "function") return "unknown";
  try {
    return (await xr.isSessionSupported(mode)) ? "yes" : "no";
  } catch (err) {
    return `error: ${err instanceof Error ? err.message : String(err)}`;
  }
}

export interface Probe {
  rows: CapabilityRow[];
  /** whether Enter VR can work at all; reason when neither VR nor AR can */
  canEnter: boolean;
  /** whether Enter AR (passthrough) can work */
  canEnterAR: boolean;
  reason?: string;
}

export async function probeCapabilities(env: CapabilityEnv): Promise<Probe> {
  const rows: CapabilityRow[] = [];
  rows.push({ label: "Secure context (https or localhost)", value: env.isSecureContext ? "yes" : "no", ok: !!env.isSecureContext });
  rows.push({ label: "navigator.xr", value: env.xr ? "present" : "missing", ok: !!env.xr });
  let vr = "no";
  let ar = "no";
  if (env.xr) {
    vr = await supported(env.xr, "immersive-vr");
    rows.push({ label: "immersive-vr", value: vr, ok: vr === "yes" });
    ar = await supported(env.xr, "immersive-ar");
    rows.push({ label: "immersive-ar", value: ar });
  }
  for (const [name, label] of API_NAMES) {
    const present = typeof env.scope[name] === "function";
    rows.push({ label, value: present ? "exposed" : "not exposed" });
  }
  if (env.userAgent) rows.push({ label: "User agent", value: env.userAgent });
  if (!env.isSecureContext) return { rows, canEnter: false, canEnterAR: false, reason: "WebXR needs stash over https (or localhost)." };
  if (!env.xr) return { rows, canEnter: false, canEnterAR: false, reason: "This browser has no WebXR (navigator.xr)." };
  const canEnterAR = ar === "yes";
  if (vr === "no") return { rows, canEnter: false, canEnterAR, reason: canEnterAR ? undefined : "This browser reports no immersive VR support." };
  return { rows, canEnter: true, canEnterAR };
}

/**
 * Whether the navbar offers VR at all: only where an immersive VR or AR
 * session can start (a headset browser, or a desktop browser with a headset
 * runtime), so ordinary desktop browsers never see it. The one exception is
 * a plain-http page, where browsers hide WebXR entirely: there the button
 * stays, and the dialog explains that stash needs https (Enter VR disabled).
 */
export async function navButtonVisible(env: CapabilityEnv): Promise<boolean> {
  if (!env.isSecureContext) return true;
  if (!env.xr || typeof env.xr.isSessionSupported !== "function") return false;
  for (const mode of ["immersive-vr", "immersive-ar"]) {
    try {
      if ((await env.xr.isSessionSupported(mode)) === true) return true;
    } catch {
      // try the next mode
    }
  }
  return false;
}

/** facts about one running session, as remembered for the readout */
export interface SessionFacts {
  at: string;
  enabledFeatures: string[] | null;
  refSpace: string;
  frameRate: number | null;
  supportedFrameRates: number[] | null;
  environmentBlendMode: string | null;
  interactionMode: string | null;
  inputProfiles: string[];
  layers: string;
}

export interface SessionLike {
  enabledFeatures?: readonly string[];
  frameRate?: number;
  supportedFrameRates?: Float32Array | readonly number[];
  environmentBlendMode?: string;
  interactionMode?: string;
  inputSources?: Iterable<InputSourceLike>;
}

export interface InputSourceLike {
  handedness?: string;
  targetRayMode?: string;
  profiles?: readonly string[];
  hand?: unknown;
}

export function describeInputSource(s: InputSourceLike): string {
  const parts = [s.handedness ?? "?", s.targetRayMode ?? "?"];
  if (s.hand) parts.push("hand");
  const p = s.profiles?.[0];
  if (p) parts.push(p);
  return parts.join(" / ");
}

export function sessionFacts(session: SessionLike, refSpace: string, layers: string, now: Date = new Date()): SessionFacts {
  const inputProfiles: string[] = [];
  for (const s of session.inputSources ?? []) inputProfiles.push(describeInputSource(s));
  return {
    at: now.toISOString(),
    enabledFeatures: session.enabledFeatures ? [...session.enabledFeatures] : null,
    refSpace,
    frameRate: typeof session.frameRate === "number" ? session.frameRate : null,
    supportedFrameRates: session.supportedFrameRates ? [...session.supportedFrameRates] : null,
    environmentBlendMode: session.environmentBlendMode ?? null,
    interactionMode: session.interactionMode ?? null,
    inputProfiles,
    layers,
  };
}

export function factsRows(f: SessionFacts): CapabilityRow[] {
  const granted = f.enabledFeatures;
  const rows: CapabilityRow[] = [
    { label: "Session at", value: f.at.replace("T", " ").replace(/\.\d+Z$/, " UTC") },
    { label: "Granted features", value: granted ? granted.join(", ") || "(none)" : "not reported (no enabledFeatures)" },
  ];
  for (const feat of OPTIONAL_FEATURES) {
    if (granted) rows.push({ label: `  ${feat}`, value: granted.includes(feat) ? "granted" : "not granted", ok: granted.includes(feat) });
  }
  rows.push({ label: "Reference space", value: f.refSpace });
  rows.push({ label: "Render path", value: f.layers });
  rows.push({ label: "Frame rate", value: f.frameRate === null ? "not reported" : `${Math.round(f.frameRate)} Hz` });
  if (f.supportedFrameRates) rows.push({ label: "Supported frame rates", value: f.supportedFrameRates.map((r) => Math.round(r)).join(", ") || "(none)" });
  rows.push({ label: "Blend mode", value: f.environmentBlendMode ?? "not reported" });
  rows.push({ label: "Interaction mode", value: f.interactionMode ?? "not reported" });
  rows.push({ label: "Input sources", value: f.inputProfiles.length ? f.inputProfiles.join("; ") : "(none yet)" });
  return rows;
}

export const FACTS_KEY = "webxr:lastSession";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function saveFacts(storage: StorageLike | undefined, f: SessionFacts): void {
  try {
    storage?.setItem(FACTS_KEY, JSON.stringify(f));
  } catch {
    // private mode, quota: the readout just won't remember
  }
}

export function loadFacts(storage: StorageLike | undefined): SessionFacts | null {
  try {
    const raw = storage?.getItem(FACTS_KEY);
    if (!raw) return null;
    const f = JSON.parse(raw) as Partial<SessionFacts>;
    if (typeof f.at !== "string" || typeof f.refSpace !== "string") return null;
    return {
      at: f.at,
      enabledFeatures: Array.isArray(f.enabledFeatures) ? f.enabledFeatures.map(String) : null,
      refSpace: f.refSpace,
      frameRate: typeof f.frameRate === "number" ? f.frameRate : null,
      supportedFrameRates: Array.isArray(f.supportedFrameRates) ? f.supportedFrameRates.filter((n) => typeof n === "number") : null,
      environmentBlendMode: typeof f.environmentBlendMode === "string" ? f.environmentBlendMode : null,
      interactionMode: typeof f.interactionMode === "string" ? f.interactionMode : null,
      inputProfiles: Array.isArray(f.inputProfiles) ? f.inputProfiles.map(String) : [],
      layers: typeof f.layers === "string" ? f.layers : "unknown",
    };
  } catch {
    return null;
  }
}

/** the readout as plain text, for the dialog's Copy button */
export function rowsText(rows: CapabilityRow[]): string {
  return rows.map((r) => `${r.label.trim()}: ${r.value}`).join("\n");
}

/** for stashXR.supports(): which immersive modes isSessionSupported() reports (false where WebXR needs https) */
export async function supportedModes(env: CapabilityEnv): Promise<{ vr: boolean; ar: boolean }> {
  if (!env.isSecureContext || !env.xr || typeof env.xr.isSessionSupported !== "function") return { vr: false, ar: false };
  const one = async (mode: string) => {
    try {
      return (await env.xr!.isSessionSupported!(mode)) === true;
    } catch {
      return false;
    }
  };
  const [vr, ar] = await Promise.all([one("immersive-vr"), one("immersive-ar")]);
  return { vr, ar };
}
