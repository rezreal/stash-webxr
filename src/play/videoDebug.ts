// The in-session video readout: what the video element and its texture are
// doing, as lines of text, and whether something looks wrong (then the
// readout shows on its own, without the setting). Pure: the app samples the
// element and the texture every XR frame and draws the lines.

export interface VideoProbe {
  /** where the picture comes from: "focus" (another plugin's page video) or "player" (library Play) */
  mode: "focus" | "player";
  /** a focusVideo() request exists (focus mode); player: always true */
  requested: boolean;
  /** an element to show (focus: video() returned one) */
  found: boolean;
  readyState: number;
  networkState: number;
  currentTime: number;
  paused: boolean;
  ended: boolean;
  muted: boolean;
  videoWidth: number;
  videoHeight: number;
  /** MediaError code, 0 = none */
  errorCode: number;
  /** "same-origin", "cross-origin", "blob", "none" */
  srcOrigin: string;
  crossOriginAttr: string | null;
  /** element in the document, and its CSS box (focus: video.js hides or resizes it sometimes) */
  connected: boolean;
  cssBox: string;
  /** texture uploads so far (THREE.Texture.version) */
  uploads: number;
  /** the screen mesh is drawn */
  screenVisible: boolean;
  projection: string;
  docVisibility: string;
  sessionVisibility: string;
  blendMode: string;
  /** the last frame-loop error, if any */
  frameError: string | null;
  /** the picture watch (pictureWatch.ts): its verdict, and whether that is a problem */
  diagnosis: string;
  diagnosisBad: boolean;
  /** the fallback in use: "none", "transcode (MP4 …)", "media layer (quad, mono)", … */
  fallback: string;
  /** decoded frames per second, null where the browser does not say */
  decodedFps: number | null;
  /** the 8 x 8 pixel probe: content / black / tainted / unknown */
  pixels: string;
  /** media layer: "off", "on (…)", "unavailable: …", "refused: …" */
  media: string;
  /** focus mode's transcode mirror, if one runs */
  mirror: string | null;
}

const READY = ["NOTHING", "METADATA", "CURRENT_DATA", "FUTURE_DATA", "ENOUGH_DATA"];
const NETWORK = ["EMPTY", "IDLE", "LOADING", "NO_SOURCE"];
const MEDIA_ERR = ["", "ABORTED", "NETWORK", "DECODE", "SRC_NOT_SUPPORTED"];

/** a problem lasting this long shows the readout even with the setting off */
export const PROBLEM_MS = 3000;

export class VideoStats {
  private lastTime = Number.NaN;
  private lastTimeAt = 0;
  private advancing = false;
  private uploadsWindow: { at: number; uploads: number }[] = [];
  private uploadsPerSec = 0;
  private problemSince: number | null = null;
  private problem: string | null = null;

  /** one sample per frame */
  sample(p: VideoProbe, nowMs: number): void {
    if (p.currentTime !== this.lastTime) {
      this.advancing = Number.isFinite(this.lastTime) && p.currentTime > this.lastTime;
      this.lastTime = p.currentTime;
      this.lastTimeAt = nowMs;
    } else if (nowMs - this.lastTimeAt > 500) this.advancing = false;
    this.uploadsWindow.push({ at: nowMs, uploads: p.uploads });
    while (this.uploadsWindow.length > 2 && nowMs - this.uploadsWindow[0]!.at > 1000) this.uploadsWindow.shift();
    const first = this.uploadsWindow[0]!;
    const span = nowMs - first.at;
    this.uploadsPerSec = span > 0 ? ((p.uploads - first.uploads) * 1000) / span : 0;
    const problem = problemOf(p, this.advancing, this.uploadsPerSec, span);
    if (problem !== this.problem) {
      this.problem = problem;
      this.problemSince = problem ? nowMs : null;
    }
  }

  /** a problem that has lasted PROBLEM_MS, or null */
  persistentProblem(nowMs: number): string | null {
    return this.problem && this.problemSince !== null && nowMs - this.problemSince >= PROBLEM_MS ? this.problem : null;
  }

  get timeAdvancing(): boolean {
    return this.advancing;
  }

  get uploadRate(): number {
    return this.uploadsPerSec;
  }

  lines(p: VideoProbe, nowMs: number): string[] {
    const problem = this.persistentProblem(nowMs) ?? this.problem;
    return [
      `Video debug (${p.mode === "focus" ? "focus mode: page video" : "in-VR player"})`,
      problem ? `PROBLEM: ${problem}` : "no problem detected",
      p.mode === "focus" ? `focusVideo request: ${p.requested ? "yes" : "NONE"} · element: ${p.found ? "found" : "NOT FOUND"}` : `element: ${p.found ? "own <video>" : "none"}`,
      `readyState ${p.readyState} ${READY[p.readyState] ?? "?"} · network ${NETWORK[p.networkState] ?? p.networkState}${p.errorCode ? ` · ERROR ${MEDIA_ERR[p.errorCode] ?? p.errorCode}` : ""}`,
      `time ${p.currentTime.toFixed(2)} s ${this.advancing ? "advancing" : "STILL"} · ${p.ended ? "ended" : p.paused ? "paused" : "playing"} · ${p.muted ? "muted" : "sound on"}`,
      `frame ${p.videoWidth} x ${p.videoHeight} · projection ${p.projection} · decoded ${p.decodedFps === null ? "?" : p.decodedFps.toFixed(1)} fps · pixels ${p.pixels}`,
      `texture uploads ${this.uploadsPerSec.toFixed(1)}/s (total ${p.uploads}) · screen ${p.screenVisible ? "drawn" : "HIDDEN"}`,
      `diagnosis: ${p.diagnosis}`,
      `fallback: ${p.fallback} · media layer ${p.media}`,
      ...(p.mirror ? [p.mirror] : []),
      `src ${p.srcOrigin} · crossorigin=${p.crossOriginAttr ?? "(none)"} · ${p.connected ? "in page" : "detached"} ${p.cssBox}`,
      `page ${p.docVisibility} · session ${p.sessionVisibility} · blend ${p.blendMode}`,
      p.frameError ? `frame error: ${p.frameError}` : "frame loop ok",
    ];
  }
}

/** what looks wrong, most basic first; null when the picture should be there */
export function problemOf(p: VideoProbe, advancing: boolean, uploadsPerSec: number, windowMs: number): string | null {
  if (p.frameError) return "the frame loop threw";
  if (!p.requested) return "no focusVideo() request yet";
  if (!p.found) return "video() returned no element";
  if (p.errorCode) return `the video failed (${MEDIA_ERR[p.errorCode] ?? p.errorCode})`;
  if (p.diagnosisBad) return p.diagnosis;
  if (p.readyState < 2) return "no frame decoded yet (readyState < 2)";
  if (p.videoWidth === 0 || p.videoHeight === 0) return "the frame has no size";
  if (!p.paused && !p.ended && !advancing) return "playing, but currentTime does not move";
  if (!p.paused && !p.ended && advancing && windowMs >= 900 && uploadsPerSec === 0) return "time moves, but no texture uploads";
  return null;
}

/** "same-origin" / "cross-origin" / "blob" / "none" for a media src against the page origin */
export function srcOriginOf(src: string, pageOrigin: string): string {
  if (!src) return "none";
  if (src.startsWith("blob:")) return "blob";
  try {
    return new URL(src, pageOrigin).origin === pageOrigin ? "same-origin" : "cross-origin";
  } catch {
    return "unparsable";
  }
}
