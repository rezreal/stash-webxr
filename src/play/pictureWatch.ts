// Watches whether a playing video actually gives a picture, says why not,
// and picks the next fallback. First headset report: "sound, no picture".
// The two live suspects:
//  - the page counts as hidden behind the immersive session, so the browser
//    stops decoding video frames (the audio goes on): "frames-stopped";
//  - the file's codec decodes audio only on the headset (videoWidth stays 0):
//    "audio-only".
// and a third the texture readout can see: frames decode but the texture
// samples black (a hardware video surface WebGL cannot read): "black".
//
// Fallbacks, in the order each diagnosis tries them:
//  - "mirror" (focus mode only): an element of our own, outside the page, on
//    the page video's own stream, following its time / pause / rate; for when
//    it is stash's in-page element whose frames stop;
//  - "transcode": stash's MP4 transcode stream (H.264), the in-VR player's own
//    element switches to it; in focus mode a muted mirror element plays it,
//    kept in step with the page's video (which keeps the sound and the clock);
//  - "media-layer": a WebXR media layer (XRMediaBinding) shows the element,
//    composited by the browser itself, with a transparent hole in the
//    three.js picture where the screen is.
// Pure.

export type Diagnosis = "waiting" | "ok" | "paused" | "audio-only" | "frames-stopped" | "black";
export type Fallback = "mirror" | "transcode" | "media-layer";

export interface PictureSample {
  nowMs: number;
  /** an element to watch */
  found: boolean;
  playing: boolean;
  currentTime: number;
  readyState: number;
  videoWidth: number;
  /** getVideoPlaybackQuality().totalVideoFrames, null where unknown */
  decodedFrames: number | null;
  /** a tiny drawImage of the element: content, all black, tainted (cross-origin), or not probed */
  pixels: "content" | "black" | "tainted" | "unknown";
}

/** how long a symptom must last, while time runs, before it counts */
export const SYMPTOM_MS = 2500;
/** black must last longer: a scene can fade to black */
export const BLACK_MS = 5000;
/** after a fallback switched, give it this long before judging again */
export const GRACE_MS = 5000;

export class PictureWatch {
  private lastTime = Number.NaN;
  private lastFrames: number | null = null;
  private framesChangedAt = 0;
  private runningSince: number | null = null;
  private noSizeSince: number | null = null;
  private blackSince: number | null = null;
  private graceUntil = 0;
  diagnosis: Diagnosis = "waiting";
  /** decoded frames per second, from the last second */
  framesPerSec = 0;
  private window: { at: number; frames: number }[] = [];

  /** after a fallback switched the picture: start over */
  reset(nowMs: number): void {
    this.lastTime = Number.NaN;
    this.lastFrames = null;
    this.runningSince = null;
    this.noSizeSince = null;
    this.blackSince = null;
    this.window = [];
    this.framesPerSec = 0;
    this.graceUntil = nowMs + GRACE_MS;
    this.diagnosis = "waiting";
  }

  sample(s: PictureSample): Diagnosis {
    const now = s.nowMs;
    const timeMoves = Number.isFinite(this.lastTime) && s.currentTime > this.lastTime;
    this.lastTime = s.currentTime;
    if (s.playing && timeMoves) this.runningSince ??= now;
    else if (!s.playing) this.runningSince = null;

    if (s.decodedFrames !== null) {
      if (s.decodedFrames !== this.lastFrames) {
        this.lastFrames = s.decodedFrames;
        this.framesChangedAt = now;
      }
      this.window.push({ at: now, frames: s.decodedFrames });
      while (this.window.length > 2 && now - this.window[0]!.at > 1000) this.window.shift();
      const first = this.window[0]!;
      this.framesPerSec = now > first.at ? ((s.decodedFrames - first.frames) * 1000) / (now - first.at) : 0;
    }
    this.noSizeSince = s.videoWidth === 0 && s.readyState >= 1 ? (this.noSizeSince ?? now) : null;
    this.blackSince = s.pixels === "black" || s.pixels === "tainted" ? (this.blackSince ?? now) : null;

    this.diagnosis = this.judge(s, now);
    return this.diagnosis;
  }

  private judge(s: PictureSample, now: number): Diagnosis {
    if (!s.found) return "waiting";
    if (!s.playing) return s.readyState >= 2 ? "paused" : "waiting";
    const running = this.runningSince !== null ? now - this.runningSince : 0;
    if (now < this.graceUntil || running < SYMPTOM_MS) return s.readyState >= 2 && s.videoWidth > 0 ? "ok" : "waiting";
    if (this.noSizeSince !== null && now - this.noSizeSince >= SYMPTOM_MS) return "audio-only";
    if (s.decodedFrames !== null && now - this.framesChangedAt >= SYMPTOM_MS) return "frames-stopped";
    if (this.blackSince !== null && now - this.blackSince >= BLACK_MS) return "black";
    return "ok";
  }
}

/** what each diagnosis tries, in order */
export const LADDER: Record<"audio-only" | "frames-stopped" | "black", Fallback[]> = {
  // the codec: a transcode decodes; the media layer would show nothing either
  "audio-only": ["transcode", "media-layer"],
  // the page video stops decoding: an element of our own first (if it is the in-page element), then the
  // browser's own media layer (if it is the hidden page), then a transcode
  "frames-stopped": ["mirror", "media-layer", "transcode"],
  // frames decode but WebGL reads black: the compositor can show them; then our own element, then a transcode
  black: ["media-layer", "mirror", "transcode"],
};

/** the next fallback for a diagnosis, skipping tried and unavailable ones; null when none is left */
export function nextFallback(d: Diagnosis, tried: ReadonlySet<Fallback>, available: (f: Fallback) => boolean): Fallback | null {
  if (d !== "audio-only" && d !== "frames-stopped" && d !== "black") return null;
  return LADDER[d].find((f) => !tried.has(f) && available(f)) ?? null;
}

export const DIAGNOSIS_TEXT: Record<Diagnosis, string> = {
  waiting: "waiting for the video",
  ok: "picture ok",
  paused: "paused (picture ok)",
  "audio-only": "AUDIO ONLY: time runs, the frame has no size (codec?)",
  "frames-stopped": "FRAMES STOPPED: time runs, no frames decode (page hidden?)",
  black: "BLACK: frames decode, the texture reads black",
};
