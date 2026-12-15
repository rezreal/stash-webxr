// The console while the in-VR player runs: Back to the library, the seek
// bar with the scene's markers on it, play / pause and ±10 s, volume, the
// projection (View) toggle, and the markers as buttons. Same sidebar frame
// as the library views, its own buttons. Pure, like layout.ts.
import { PROJECTION_LABELS, isFisheye, type Projection } from "../play/projection.ts";
import { KEY_LABELS, chromaToBar, keyColorLabel, type ChromaSettings, type KeyMode } from "../play/keying.ts";
import { formatDuration, type Marker } from "../stash/scenes.ts";
import { CANVAS_H, type Rect, type Widget } from "./widgets.ts";

/** what the console shows of the player; times in whole seconds, so it redraws once a second */
export interface PlayerView {
  sceneId: string;
  title: string;
  markers: Marker[];
  durationSec: number;
  timeSec: number;
  playing: boolean;
  buffering: boolean;
  error: string | null;
  /** 0..1 */
  volume: number;
  muted: boolean;
  /** the browser refused sound without a click: playing muted until Unmute */
  soundBlocked: boolean;
  projection: Projection;
  /** projection is the guess (no per-scene override) */
  auto: boolean;
  /** brought closer (m, positive) or pushed away with the thumbstick */
  zoom?: number;
  /** the sound: stays with the scene or as recorded; null: not routed (no Web Audio) */
  sound?: "spatial" | "original" | null;
  /** a fisheye's lens, degrees (shown with fisheye projections) */
  fov?: number;
  /** what is cut out: the hall or your room shows around the performers */
  key?: KeyMode;
  chroma?: ChromaSettings;
  /** the chroma key's settings show in place of the markers */
  tuning?: boolean;
  /** passthrough while this scene plays; null: the session cannot show it */
  passthrough?: boolean | null;
  /** the element's playback rate when it is not 1 (another plugin may slow the video down); shown next to the state */
  rate?: number;
}

const PAD = 24;
const SIDE_W = 320;
const X0 = PAD + SIDE_W + 28;
const X1 = 2048 - PAD;
const CW = X1 - X0;
export const MAX_PLAYER_MARKERS = 15;

const r = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

export const SEEK_BAR = r(X0, 220, CW, 100);
export const VOLUME_BAR = r(X0 + 1340, 400, CW - 1340, 90);

export function statusText(p: PlayerView): string {
  const time = `${formatDuration(p.timeSec) || "0:00"} / ${formatDuration(p.durationSec) || "–:––"}`;
  const state = p.error ? "Stopped" : p.buffering ? "Loading…" : p.playing ? "Playing" : "Paused";
  const rate = p.rate !== undefined && Number.isFinite(p.rate) && Math.abs(p.rate - 1) > 0.001 ? ` · ${Math.round(p.rate * 100) / 100}×` : "";
  return `${time} · ${state}${rate}`;
}

export const CHROMA_FIELDS = ["similarity", "smoothness", "spill"] as const;
const CHROMA_NAMES: Record<(typeof CHROMA_FIELDS)[number], string> = { similarity: "Similarity", smoothness: "Smoothness", spill: "Spill" };

/** the chroma key's color and its three sliders, where the markers are */
function chromaPanel(c: ChromaSettings | undefined): Widget[] {
  const out: Widget[] = [];
  out.push({ kind: "text", rect: r(X0, 606, 700, 50), text: "Chroma key", size: 32, bold: true });
  out.push({ kind: "button", rect: r(X1 - 420, 596, 420, 70), label: `Screen: ${c ? keyColorLabel(c.color) : "Green"}`, action: { type: "player", cmd: { cmd: "keyColor" } } });
  CHROMA_FIELDS.forEach((f, i) => {
    const y = 700 + i * 120;
    const v = c?.[f] ?? 0;
    out.push({ kind: "text", rect: r(X0, y + 14, 300, 50), text: `${CHROMA_NAMES[f]} ${v.toFixed(2)}`, size: 30 });
    out.push({ kind: "slider", rect: r(X0 + 320, y, CW - 320, 80), value: chromaToBar(f, v), action: { type: "player", cmd: { cmd: "chroma", field: f } } });
  });
  return out;
}

export function playerLayout(p: PlayerView): Widget[] {
  const out: Widget[] = [];
  const h = 76;
  out.push({ kind: "button", rect: r(PAD, 32, SIDE_W, h), label: "◀ Library", action: { type: "stopPlayer" } });
  out.push({ kind: "button", rect: r(PAD, 32 + h + 14, SIDE_W, h), label: "Hide console", action: { type: "player", cmd: { cmd: "hideConsole" } } });
  if (typeof p.passthrough === "boolean")
    out.push({ kind: "button", rect: r(PAD, 32 + 2 * (h + 14), SIDE_W, h), label: "Passthrough", action: { type: "player", cmd: { cmd: "passthrough" } }, active: p.passthrough });
  {
    const key = p.key ?? "none";
    out.push({ kind: "button", rect: r(PAD, 32 + 4 * (h + 14), SIDE_W, h), label: `Cut-out: ${KEY_LABELS[key]}`, action: { type: "player", cmd: { cmd: "key" } }, active: key !== "none" });
    if (key === "chroma")
      out.push({ kind: "button", rect: r(PAD, 32 + 5 * (h + 14), SIDE_W, h), label: "Tune key", action: { type: "player", cmd: { cmd: "tuneKey" } }, active: !!p.tuning });
  }
  const z = Math.round((p.zoom ?? 0) * 10) / 10;
  if (p.sound)
    out.push({ kind: "button", rect: r(PAD, 32 + 6 * (h + 14), SIDE_W, h), label: p.sound === "spatial" ? "Sound: Spatial" : "Sound: Original", action: { type: "player", cmd: { cmd: "sound" } }, active: p.sound === "spatial" });
  if (z !== 0)
    out.push({ kind: "button", rect: r(PAD, 32 + 7 * (h + 14), SIDE_W, h), label: `Zoom ${z > 0 ? "+" : ""}${z.toFixed(1)} m · reset`, action: { type: "player", cmd: { cmd: "resetZoom" } } });
  if (isFisheye(p.projection))
    out.push({ kind: "button", rect: r(PAD, 32 + 3 * (h + 14), SIDE_W, h), label: `Lens: ${Math.round(p.fov ?? 190)}°`, action: { type: "player", cmd: { cmd: "lens" } } });
  out.push({ kind: "button", rect: r(PAD, CANVAS_H - 32 - 2 * h - 14, SIDE_W, h), label: "Re-centre", action: { type: "recenter" } });
  out.push({ kind: "button", rect: r(PAD, CANVAS_H - 32 - h, SIDE_W, h), label: "Exit VR", action: { type: "exit" } });

  out.push({ kind: "text", rect: r(X0, 28, CW, 64), text: p.title, size: 46, bold: true });
  out.push({ kind: "text", rect: r(X0, 104, CW - 600, 72), text: statusText(p), size: 34, tone: "muted" });
  out.push({
    kind: "button",
    rect: r(X1 - 580, 104, 580, 80),
    label: `View: ${PROJECTION_LABELS[p.projection]}${p.auto ? " · auto" : ""}`,
    action: { type: "player", cmd: { cmd: "projection" } },
  });

  const d = p.durationSec;
  out.push({
    kind: "slider",
    rect: SEEK_BAR,
    value: d > 0 ? Math.min(1, p.timeSec / d) : 0,
    action: { type: "player", cmd: { cmd: "seekBar" } },
    ticks: d > 0 ? p.markers.map((m) => m.seconds / d).filter((f) => f >= 0 && f <= 1) : [],
  });

  const ty = 370;
  const th = 150;
  out.push({ kind: "button", rect: r(X0, ty, 300, th), label: "−10 s", action: { type: "player", cmd: { cmd: "skip", delta: -10 } } });
  out.push({ kind: "button", rect: r(X0 + 320, ty, 420, th), label: p.playing ? "❚❚ Pause" : "▶ Play", action: { type: "player", cmd: { cmd: "toggle" } }, primary: true });
  out.push({ kind: "button", rect: r(X0 + 760, ty, 300, th), label: "+10 s", action: { type: "player", cmd: { cmd: "skip", delta: 10 } } });
  out.push({ kind: "button", rect: r(X0 + 1100, ty, 220, th), label: p.muted || p.soundBlocked ? "Unmute" : "Mute", action: { type: "player", cmd: { cmd: "mute" } }, active: p.muted || p.soundBlocked });
  out.push({ kind: "slider", rect: VOLUME_BAR, value: p.muted ? 0 : p.volume, action: { type: "player", cmd: { cmd: "volumeBar" } } });

  const note = p.error ?? (p.soundBlocked ? "The browser started the scene without sound: press Unmute." : "");
  if (note) out.push({ kind: "text", rect: r(X0, 540, CW, 50), text: note, size: 30, tone: p.error ? "error" : "accent" });

  if (p.tuning && p.key === "chroma") out.push(...chromaPanel(p.chroma));
  else if (p.markers.length) {
    const extra = p.markers.length - MAX_PLAYER_MARKERS;
    out.push({ kind: "text", rect: r(X0, 606, CW, 50), text: `Markers${extra > 0 ? ` (first ${MAX_PLAYER_MARKERS} of ${p.markers.length})` : ""}`, size: 32, bold: true });
    const cols = 3;
    const gap = 20;
    const w = (CW - (cols - 1) * gap) / cols;
    p.markers.slice(0, MAX_PLAYER_MARKERS).forEach((m, i) => {
      out.push({
        kind: "button",
        rect: r(X0 + (i % cols) * (w + gap), 666 + Math.floor(i / cols) * 76, w, 62),
        label: `${formatDuration(m.seconds)}  ${m.title || m.tag || "Marker"}`,
        action: { type: "player", cmd: { cmd: "seek", sec: m.seconds } },
      });
    });
  }
  out.push({
    kind: "text",
    rect: r(X0, 1066, CW, 56),
    text: "Point at the bar to seek. Thumbstick up / down zooms. Grip hides or shows the console.",
    size: 28,
    tone: "muted",
  });
  return out;
}
