// Focus mode's video screen: ANOTHER plugin's page <video> (stash's
// video.vjs-tech, driven by that plugin) on the in-VR player's meshes. It
// only displays: no playback, no progress, no controls. video() is read
// every frame, since stash's player can swap its element; the texture
// follows. The projection is guessed like library playback (scene details
// from stash, the frame's size) and the per-scene override (the console's
// View button in library playback) still wins.
//
// Fallbacks (play/pictureWatch.ts): a MIRROR - an element of our own, not in
// the page, playing either the page video's own stream ("direct", seeking
// along) or stash's MP4 transcode (restarted with start= after a seek), in
// step with the page's video, which keeps the sound and the clock Skilltree
// drives - and a punched hole for the media layer (the app owns the layer).
import * as THREE from "three";
import type { FocusVideoOptions, Rect } from "../contract.ts";
import { frameRect } from "../play/focus.ts";
import type { GazePicture } from "../play/gaze.ts";
import { guessFov, guessProjection, loadOverride, screenSpec, shapeOf, type Projection, type StorageLike } from "../play/projection.ts";
import type { SceneDetail, SceneSource } from "../stash/scenes.ts";
import { DIRECT_MIN_SEEK_MS, MIRROR_MIN_RESTART_MS, directMirrorStep, mirrorStep, pickTranscode, transcodeUrl } from "../play/transcode.ts";
import { PUNCH_MATERIAL, buildProjection, clearProjection, setPictureMaterial } from "./player.ts";

export class FocusScreen {
  /** rig-local, under the focus group */
  readonly group = new THREE.Group();
  readonly request: FocusVideoOptions;
  /** the user's per-scene View choice, read once */
  private readonly override: Projection | null;
  private readonly material = new THREE.MeshBasicMaterial({ toneMapped: false });
  private el: HTMLVideoElement | null = null;
  private texture: THREE.VideoTexture | null = null;
  private detail: SceneDetail | null = null;
  private projection: Projection = "flat";
  private fov = 190;
  private builtFor = "";
  private lastVideoTime = -1;
  private disposed = false;
  private readonly source: SceneSource;
  private readonly log: (...a: unknown[]) => void;
  private page: HTMLVideoElement | null = null;
  private mirror: { kind: "direct" | "transcode"; el: HTMLVideoElement; url: string; offset: number; restartedAt: number; started: boolean; restarts: number } | null = null;
  private punch = false;
  /** the transcode in use, for the readout; null = the page's own video */
  transcodeLabel: string | null = null;

  constructor(request: FocusVideoOptions, source: SceneSource, storage: StorageLike | undefined, log: (...a: unknown[]) => void) {
    this.request = request;
    this.source = source;
    this.log = log;
    this.override = request.sceneId ? loadOverride(storage, request.sceneId) : null;
    this.group.visible = false;
    if (request.sceneId) {
      source
        .findScene(request.sceneId)
        .then((d) => {
          if (!this.disposed) this.detail = d;
        })
        .catch((err) => log("[webxr] focus: no scene details", err));
    }
  }

  private video(): HTMLVideoElement | null {
    try {
      const v = this.request.video();
      return v && typeof (v as HTMLVideoElement).videoWidth === "number" ? v : null;
    } catch {
      return null;
    }
  }

  private size(): { w: number; h: number } {
    const v = this.el;
    return { w: v?.videoWidth || this.detail?.width || 1920, h: v?.videoHeight || this.detail?.height || 1080 };
  }

  private pickProjection(w: number, h: number): Projection {
    const d = this.detail;
    if (d?.view?.projection) return d.view.projection;
    if (this.override) return this.override;
    return guessProjection({ width: w, height: h, names: d ? [...d.fileNames, d.title] : [], tags: d ? d.tags.map((t) => t.name) : [] });
  }

  /**
   * The transcode fallback: a muted mirror element on stash's MP4 transcode,
   * kept in step with the page's video. Resolves whether it started.
   */
  async useTranscode(): Promise<boolean> {
    if (this.mirror?.kind === "transcode" || this.disposed || !this.request.sceneId) return false;
    try {
      const streams = await this.source.sceneStreams(this.request.sceneId);
      const pick = pickTranscode(streams, this.detail?.stream ?? this.page?.currentSrc ?? "");
      if (!pick || this.disposed) return false;
      this.dropMirror();
      const el = this.mirrorElement("use-credentials");
      this.mirror = { kind: "transcode", el, url: pick.url, offset: 0, restartedAt: 0, started: false, restarts: 0 };
      this.transcodeLabel = pick.label || pick.url;
      return true;
    } catch (err) {
      this.log("[webxr] focus: no transcode", err);
      return false;
    }
  }

  /**
   * The direct mirror fallback: an element of our own (not in the page) on
   * the page video's own stream, following its time, pause and rate. For a
   * page video whose frames stop behind the session. Silent (volume 0, or
   * muted where the browser wants that); the page's video keeps the sound.
   */
  useDirectMirror(): boolean {
    const page = this.page;
    const url = page?.currentSrc || page?.src || "";
    if (this.mirror || this.disposed || !page || !url || url.startsWith("blob:")) return false;
    const el = this.mirrorElement(page.getAttribute("crossorigin") as "anonymous" | "use-credentials" | null);
    el.src = url;
    this.mirror = { kind: "direct", el, url, offset: 0, restartedAt: 0, started: true, restarts: 1 };
    this.transcodeLabel = null;
    return true;
  }

  private mirrorElement(crossOrigin: "anonymous" | "use-credentials" | null): HTMLVideoElement {
    const el = document.createElement("video");
    if (crossOrigin !== null) el.crossOrigin = crossOrigin;
    // audible to the browser's policies (video-only players are paused sooner), silent to the ear
    el.volume = 0;
    el.playsInline = true;
    el.preload = "auto";
    el.addEventListener("error", () => this.log("[webxr] focus: mirror error", el.error?.code, el.error?.message));
    return el;
  }

  private playMirror(el: HTMLVideoElement): void {
    el.play().catch((err: unknown) => {
      if ((err as { name?: string })?.name === "NotAllowedError" && !el.muted) {
        el.muted = true;
        el.play().catch((e) => this.log("[webxr] focus: muted mirror play() failed", e));
      } else if ((err as { name?: string })?.name !== "AbortError") this.log("[webxr] focus: mirror play() failed", err);
    });
  }

  private dropMirror(): void {
    const m = this.mirror;
    if (!m) return;
    this.mirror = null;
    m.el.pause();
    m.el.removeAttribute("src");
    m.el.load();
  }

  /** keeps the mirror with the page's video: same time (seeking, or restarting a transcode there), play / pause, rate */
  private syncMirror(page: HTMLVideoElement | null): void {
    const m = this.mirror;
    if (!m || !page) return;
    const now = performance.now();
    if (m.kind === "direct") {
      const d = directMirrorStep({
        pageTime: page.currentTime || 0,
        pagePaused: page.paused || page.ended,
        mirrorTime: m.el.currentTime || 0,
        mirrorPaused: m.el.paused,
        sinceSeekMs: m.restartedAt ? now - m.restartedAt : DIRECT_MIN_SEEK_MS,
      });
      if (d.kind === "seek" && m.el.readyState >= 1) {
        m.el.currentTime = d.sec;
        m.restartedAt = now;
        m.restarts++;
      } else if (d.kind === "play") this.playMirror(m.el);
      else if (d.kind === "pause") m.el.pause();
      if (page.playbackRate && m.el.playbackRate !== page.playbackRate) m.el.playbackRate = page.playbackRate;
      return;
    }
    const step = mirrorStep({
      pageTime: page.currentTime || 0,
      pagePaused: page.paused || page.ended,
      mirrorTime: m.el.currentTime || 0,
      mirrorPaused: m.el.paused,
      offset: m.offset,
      sinceRestartMs: m.started ? now - m.restartedAt : MIRROR_MIN_RESTART_MS,
      started: m.started,
    });
    if (step.kind === "restart") {
      m.offset = Math.max(0, Math.floor(step.startSec));
      m.el.src = transcodeUrl(m.url, m.offset);
      m.restartedAt = now;
      m.started = true;
      m.restarts++;
      if (!page.paused) this.playMirror(m.el);
    } else if (step.kind === "play") this.playMirror(m.el);
    else if (step.kind === "pause") m.el.pause();
    if (page.playbackRate && m.el.playbackRate !== page.playbackRate) m.el.playbackRate = page.playbackRate;
  }

  /** the media-layer fallback: a hole where the screen is (true) or the video texture (false) */
  setPunch(on: boolean): void {
    this.punch = on;
    setPictureMaterial(this.group, on ? PUNCH_MATERIAL : this.material);
  }

  /** for the readout: the mirror's state */
  mirrorText(): string | null {
    const m = this.mirror;
    if (!m) return null;
    const drift = (this.page?.currentTime ?? 0) - (m.offset + (m.el.currentTime || 0));
    return `${m.kind} mirror at ${(m.offset + (m.el.currentTime || 0)).toFixed(1)} s (drift ${drift.toFixed(1)} s, ${m.restarts} ${m.kind === "direct" ? "seeks" : "starts"}, readyState ${m.el.readyState}, ${m.el.paused ? "paused" : "playing"}${m.el.muted ? ", muted" : ""})`;
  }

  /** every XR frame: follow the element, rebuild on a new size or guess, a fresh texture when it moved on */
  frame(): void {
    if (this.disposed) return;
    this.page = this.video();
    this.syncMirror(this.page);
    // the texture shows the mirror once there is one; the page's video keeps the sound and the clock
    const v = this.mirror?.el ?? this.page;
    if (v !== this.el) {
      this.el = v;
      this.texture?.dispose();
      this.texture = v ? new THREE.VideoTexture(v) : null;
      if (this.texture) this.texture.colorSpace = THREE.SRGBColorSpace;
      this.lastVideoTime = -1;
    }
    const { w, h } = this.size();
    const p = this.pickProjection(w, h);
    const d = this.detail;
    const fov = d?.view?.fov ?? guessFov({ names: d ? [...d.fileNames, d.title] : [], tags: d ? d.tags.map((t) => t.name) : [] });
    const key = `${p}:${w}x${h}:${fov}`;
    if (key !== this.builtFor) {
      this.builtFor = key;
      this.projection = p;
      this.fov = fov;
      buildProjection(this.group, this.material, p, w, h, fov);
      if (this.punch) setPictureMaterial(this.group, PUNCH_MATERIAL);
    }
    // a black screen until the element has a picture, so where it is (and that it is) shows
    const ready = !!v && v.readyState >= 2;
    this.group.visible = !!v;
    const map = ready ? this.texture : null;
    if (this.material.map !== map) {
      this.material.map = map;
      this.material.color.set(map ? 0xffffff : 0x000000);
      this.material.needsUpdate = true;
    }
    // requestVideoFrameCallback may not fire while the page is behind an immersive session
    if (v && this.texture && v.readyState >= 2 && v.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = v.currentTime;
      this.texture.needsUpdate = true;
    }
  }

  /** the element shown now (the mirror once there is one), for the readout and the media layer */
  element(): HTMLVideoElement | null {
    return this.el;
  }

  /** the page's own video (sound, clock) */
  pageElement(): HTMLVideoElement | null {
    return this.page;
  }

  /** texture uploads so far (each needsUpdate bumps the version), for the readout */
  uploads(): number {
    return this.texture?.version ?? 0;
  }

  get screenVisible(): boolean {
    return this.group.visible && this.material.map !== null;
  }

  current(): { projection: Projection; w: number; h: number } {
    const { w, h } = this.size();
    return { projection: this.projection, w, h };
  }

  immersive(): boolean {
    return shapeOf(this.projection) !== "flat";
  }

  /** what screen() reports, rig-local */
  screenLocal(): ReturnType<typeof screenSpec> & { frameRect: Rect } {
    const { w, h } = this.size();
    return { ...screenSpec(this.projection, w, h, this.fov), frameRect: frameRect(this.projection, w, h, this.fov) };
  }

  /** what gaze() measures against while a video shows; the ray comes in this.group's frame */
  gazePicture(): GazePicture | null {
    if (!this.group.visible) return null;
    const { w, h } = this.size();
    return { projection: this.projection, width: w, height: h, fov: this.fov };
  }

  /** frees the GPU side; the page's video is not touched */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    clearProjection(this.group, this.material);
    this.texture?.dispose();
    this.material.dispose();
    this.el = null;
    this.dropMirror();
  }
}
