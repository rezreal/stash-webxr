// How a scene is shown in VR, kept with the scene in stash: one custom
// field, `webxr_view`, holding JSON. Written only when the viewer changes
// something (the console's View button and friends), so every headset and
// browser shows the scene the same way afterwards. Other plugins' custom
// fields are left alone (a partial update). Pure, apart from the writer's
// timer.
import { PROJECTIONS, type Projection } from "./projection.ts";
import { KEY_MODES, type ChromaSettings, type KeyMode } from "./keying.ts";

export const VIEW_FIELD = "webxr_view";

export interface SceneView {
  projection?: Projection;
  /** brought closer (m, positive) or pushed away with the thumbstick */
  zoom?: number;
  /** a fisheye lens's field of view, degrees (the Lens button) */
  fov?: number;
  /** played with passthrough (AR) or without; absent: as the room is */
  passthrough?: boolean;
  /** false: the sound as recorded, with your head; absent: spatial (stays with the scene) */
  spatialAudio?: boolean;
  /** what is cut out while passthrough shows; absent: guessed ("_alpha" fisheye files) */
  key?: KeyMode;
  /** the chroma key's settings */
  chroma?: ChromaSettings;
}

function readChroma(o: unknown): ChromaSettings | null {
  if (!o || typeof o !== "object") return null;
  const r = o as Record<string, unknown>;
  const num = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
  const color = typeof r.color === "string" && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color.toLowerCase() : null;
  const similarity = num(r.similarity, 1);
  const smoothness = num(r.smoothness, 1);
  const spill = num(r.spill, 1);
  return color && similarity !== null && smoothness !== null && spill !== null ? { color, similarity, smoothness, spill } : null;
}

/** the view stored in a scene's custom fields; null when none (or unreadable) */
export function readSceneView(customFields: Readonly<Record<string, unknown>> | null | undefined): SceneView | null {
  const raw = customFields?.[VIEW_FIELD];
  let o: unknown = raw;
  if (typeof raw === "string") {
    try {
      o = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!o || typeof o !== "object") return null;
  const r = o as Record<string, unknown>;
  const v: SceneView = {};
  if (typeof r.projection === "string" && (PROJECTIONS as string[]).includes(r.projection)) v.projection = r.projection as Projection;
  if (typeof r.passthrough === "boolean") v.passthrough = r.passthrough;
  if (r.spatialAudio === false) v.spatialAudio = false;
  if (typeof r.zoom === "number" && Number.isFinite(r.zoom) && Math.abs(r.zoom) <= 20 && r.zoom !== 0) v.zoom = r.zoom;
  if (typeof r.fov === "number" && Number.isFinite(r.fov) && r.fov >= 90 && r.fov <= 360) v.fov = r.fov;
  if (typeof r.key === "string" && (KEY_MODES as string[]).includes(r.key)) v.key = r.key as KeyMode;
  const chroma = readChroma(r.chroma);
  if (chroma) v.chroma = chroma;
  return Object.keys(v).length ? v : null;
}

/** the field's value; null removes the field (nothing worth keeping) */
export function writeSceneView(v: SceneView): string | null {
  const out: SceneView = {};
  if (v.projection) out.projection = v.projection;
  if (typeof v.passthrough === "boolean") out.passthrough = v.passthrough;
  if (v.spatialAudio === false) out.spatialAudio = false;
  if (typeof v.fov === "number") out.fov = v.fov;
  if (typeof v.zoom === "number" && v.zoom !== 0) out.zoom = v.zoom;
  if (v.key) out.key = v.key;
  if (v.chroma) out.chroma = { ...v.chroma };
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

/**
 * Coalesces quick changes (clicking View through the projections) into one
 * write after `delayMs`; flush() writes a pending change now.
 */
export class SceneViewWriter {
  private pending: SceneView | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  private readonly save: (value: string | null) => Promise<void>;
  private readonly delayMs: number;
  private readonly log: (...a: unknown[]) => void;

  constructor(save: (value: string | null) => Promise<void>, delayMs = 1500, log: (...a: unknown[]) => void = () => undefined) {
    this.save = save;
    this.delayMs = delayMs;
    this.log = log;
  }

  set(v: SceneView): void {
    this.pending = { ...v };
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delayMs);
  }

  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const v = this.pending;
    this.pending = null;
    if (!v) return;
    try {
      await this.save(writeSceneView(v));
    } catch (err) {
      this.log("[webxr] could not save the scene's view", err);
    }
  }
}
