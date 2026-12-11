// Saving progress from the in-VR player the way stash's own player does
// (its trackActivity video.js plugin): every SAVE_MS of playing the
// resume time and the time played since the last save go to
// sceneSaveActivity; once the played share of the scene reaches stash's
// "minimum play percent" (Settings > Interface > Scene player), one
// sceneAddPlay. Pausing, the end and stopping save at once. Reaching
// the end saves resume time 0, so the scene leaves Continue watching. With
// stash's "track activity" off nothing is saved. Pure: the clock and the
// mutations come in.

export interface ProgressSink {
  saveActivity(sceneId: string, resumeSec: number, playDurationSec: number): Promise<void>;
  addPlay(sceneId: string): Promise<void>;
}

export interface PlayerPrefs {
  /** stash's trackActivity (default true) */
  trackActivity: boolean;
  /** stash's minimumPlayPercent (default 0: the first moment played counts) */
  minimumPlayPercent: number;
}

export const DEFAULT_PREFS: PlayerPrefs = { trackActivity: true, minimumPlayPercent: 0 };

/** stash's UI config (configuration { ui }) -> what the tracker needs */
export function parsePrefs(ui: unknown): PlayerPrefs {
  const u = (ui && typeof ui === "object" ? ui : {}) as Record<string, unknown>;
  const pct = typeof u.minimumPlayPercent === "number" && Number.isFinite(u.minimumPlayPercent) ? u.minimumPlayPercent : 0;
  return { trackActivity: u.trackActivity !== false, minimumPlayPercent: Math.min(100, Math.max(0, pct)) };
}

export const SAVE_MS = 10_000;
/** a step longer than this between updates is a stall (or a hidden tab), not playing */
const MAX_STEP_MS = 2_000;
/** this close to the end counts as finished */
const END_SLACK_SEC = 2;

export interface PlaybackSample {
  nowMs: number;
  timeSec: number;
  durationSec: number;
  playing: boolean;
}

export class ProgressTracker {
  private readonly sceneId: string;
  private readonly sink: ProgressSink;
  private readonly prefs: PlayerPrefs;
  private readonly log: (...a: unknown[]) => void;
  private lastNow: number | null = null;
  /** played since the last save, ms */
  private unsaved = 0;
  /** played in total, ms */
  private played = 0;
  private lastTime = 0;
  private counted = false;
  private finished = false;
  private pending: Promise<void> = Promise.resolve();

  constructor(sceneId: string, sink: ProgressSink, prefs: PlayerPrefs = DEFAULT_PREFS, log: (...a: unknown[]) => void = () => undefined) {
    this.sceneId = sceneId;
    this.sink = sink;
    this.prefs = prefs;
    this.log = log;
  }

  /** whether sceneAddPlay has been sent */
  get playCounted(): boolean {
    return this.counted;
  }

  /** call often (every frame is fine) */
  update(s: PlaybackSample): void {
    if (!this.prefs.trackActivity) return;
    if (this.lastNow !== null && s.playing) {
      const step = s.nowMs - this.lastNow;
      if (step > 0 && step <= MAX_STEP_MS) {
        this.unsaved += step;
        this.played += step;
      }
    }
    this.lastNow = s.nowMs;
    if (s.playing) this.lastTime = s.timeSec;
    if (s.playing) this.finished = false;

    if (!this.counted && s.playing && this.played > 0 && s.durationSec > 0) {
      const pct = (this.played / 1000 / s.durationSec) * 100;
      if (pct >= this.prefs.minimumPlayPercent) {
        this.counted = true;
        this.queue(() => this.sink.addPlay(this.sceneId), "sceneAddPlay");
      }
    }
    // every SAVE_MS of playing
    if (s.playing && this.unsaved >= SAVE_MS) this.save(s);
  }

  /** paused, ended or stopped: save now (if anything changed) */
  flush(s: PlaybackSample): Promise<void> {
    if (!this.prefs.trackActivity) return this.pending;
    this.update({ ...s, playing: false });
    const atEnd = s.durationSec > 0 && s.timeSec >= s.durationSec - END_SLACK_SEC;
    if (atEnd) {
      if (!this.finished) {
        this.finished = true;
        this.save({ ...s, timeSec: 0 });
      }
    } else if (this.unsaved > 0 || Math.abs(s.timeSec - this.lastTime) >= 1) {
      this.save(s);
    }
    return this.pending;
  }

  private save(s: PlaybackSample): void {
    const resume = Math.max(0, s.timeSec);
    const played = this.unsaved / 1000;
    this.unsaved = 0;
    this.lastTime = s.timeSec;
    this.queue(() => this.sink.saveActivity(this.sceneId, resume, played), "sceneSaveActivity");
  }

  /** in order, one at a time; a failed save is logged, not retried */
  private queue(fn: () => Promise<void>, what: string): void {
    this.pending = this.pending.then(fn).catch((err) => this.log(`[webxr] ${what} failed`, err));
  }
}
