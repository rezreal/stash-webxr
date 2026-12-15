// The in-VR scene player: one <video> on stash's stream (same origin, its
// session cookie) on a THREE.VideoTexture, shown as the projection asks: a
// flat screen ahead (mono, or one half per eye for side-by-side 3D) or a
// sphere around the eyes (180° / 360°). Stereo uses three.js's XR eye
// layers: the left eye's mesh is on layer 1, the right eye's on layer 2.
//
// Created inside the XR select that pressed Play, so play() has the click's
// user activation; if the browser still refuses sound it plays muted and the
// console offers Unmute (another click). If the direct stream will not play
// (a codec the browser lacks), stash's transcoded MP4 stream is tried once;
// seeking in a transcode may not work.
//
// Progress goes to stash through play/progress.ts. Rig-local: the group
// hangs under the rig's `eyes`; screenLocal() is in that frame.
import * as THREE from "three";
import {
  SPHERE_R,
  eyeFrame,
  eyeUv,
  flatSize,
  guessProjection,
  clampZoom,
  zoomedSpec,
  clearOverride,
  fisheyeMesh,
  guessFov,
  isFisheye,
  loadOverride,
  nextFov,
  nextProjection,
  screenSpec,
  shapeOf,
  stereoOf,
  FLAT,
  type Projection,
  type StorageLike,
} from "../play/projection.ts";
import { frameRect } from "../play/focus.ts";
import { pickTranscode } from "../play/transcode.ts";
import { SceneViewWriter, VIEW_FIELD, type SceneView } from "../play/sceneView.ts";
import type { GazePicture } from "../play/gaze.ts";
import { ORIGINAL_MIX, SpatialSound, channelMix, type HeadPose } from "../play/spatialAudio.ts";
import { DEFAULT_CHROMA, KEY_FRAGMENT, KEY_VERTEX, activeKey, chromaFromBar, guessKey, hexRgb, nextKeyColor, nextKeyMode, type ChromaSettings, type KeyMode } from "../play/keying.ts";
import type { Rect } from "../contract.ts";
import { ProgressTracker, type PlayerPrefs, type PlaybackSample } from "../play/progress.ts";
import type { SceneDetail, SceneSource } from "../stash/scenes.ts";
import type { PlayerView } from "../vrui/playerLayout.ts";
import type { PlayerCmd } from "../vrui/widgets.ts";

const VOLUME_KEY = "stash-webxr:volume";

export interface ScenePlayerOptions {
  scene: SceneDetail;
  startSec: number;
  source: SceneSource;
  prefs: PlayerPrefs;
  storage?: StorageLike;
  /** something the console shows may have changed */
  onChange(): void;
  log?(...a: unknown[]): void;
}

function readVolume(storage: StorageLike | undefined): number {
  try {
    const v = Number(storage?.getItem(VOLUME_KEY));
    return storage?.getItem(VOLUME_KEY) != null && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
  } catch {
    return 1;
  }
}

function remapUv(g: THREE.BufferGeometry, uv: { u0: number; du: number; v0: number; dv: number }): THREE.BufferGeometry {
  const a = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) a.setXY(i, uv.u0 + a.getX(i) * uv.du, uv.v0 + a.getY(i) * uv.dv);
  a.needsUpdate = true;
  return g;
}

/**
 * The media-layer fallback's hole: writes rgba(0,0,0,0) where the screen is,
 * so the browser's media layer behind three.js's picture shows through.
 * Shared, never disposed.
 */
export const PUNCH_MATERIAL = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, blending: THREE.NoBlending, toneMapped: false });

/** puts `material` on the group's picture meshes (not the invisible raycast proxy) */
export function setPictureMaterial(group: THREE.Group, material: THREE.Material): void {
  for (const c of group.children) {
    const m = c as THREE.Mesh;
    const cur = m.material as THREE.Material | undefined;
    if (cur && cur.visible !== false) m.material = material;
  }
}

/** a stable small id per element, so a media layer knows when the element changed */
const ids = new WeakMap<object, number>();
let nextId = 1;
export function elementId(el: object): number {
  let id = ids.get(el);
  if (id === undefined) ids.set(el, (id = nextId++));
  return id;
}

/** removes and frees the group's meshes (the shared video material stays) */
export function clearProjection(group: THREE.Group, material: THREE.Material): void {
  for (const c of [...group.children]) {
    group.remove(c);
    const m = c as THREE.Mesh;
    m.geometry?.dispose();
    if (m.material !== material && m.material !== PUNCH_MATERIAL) (m.material as THREE.Material | undefined)?.dispose();
  }
}

/**
 * Fills `group` (emptied first) with the meshes a projection needs for a w x h
 * frame: a flat screen or a sphere, one per eye for stereo (eye layers 1 / 2).
 * Returns the flat screen's invisible raycast stand-in, null on spheres.
 */
export function buildProjection(group: THREE.Group, material: THREE.Material, p: Projection, w: number, h: number, fov = 190): THREE.Mesh | null {
  clearProjection(group, material);
  const stereo = stereoOf(p) !== "mono";
  const shape = shapeOf(p);
  const base = (): THREE.BufferGeometry => {
    if (shape === "flat") {
      const eye = eyeFrame(p, w, h);
      const { widthM, heightM } = flatSize(eye.width / eye.height);
      const g = new THREE.PlaneGeometry(widthM, heightM);
      g.translate(0, FLAT.lift, -FLAT.dist);
      return g;
    }
    if (isFisheye(p)) {
      const m = fisheyeMesh(fov, SPHERE_R);
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(m.positions, 3));
      g.setAttribute("uv", new THREE.BufferAttribute(m.uvs, 2));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      return g;
    }
    // seen from inside (x mirrored); u runs left to right across the front, u = 0.5 straight ahead (-Z)
    const g = shape === "180" ? new THREE.SphereGeometry(SPHERE_R, 64, 48, Math.PI, Math.PI) : new THREE.SphereGeometry(SPHERE_R, 96, 48, Math.PI / 2, Math.PI * 2);
    g.scale(-1, 1, 1);
    return g;
  };
  const eyes: ("mono" | "left" | "right")[] = stereo ? ["left", "right"] : ["mono"];
  for (const eye of eyes) {
    const mesh = new THREE.Mesh(remapUv(base(), eyeUv(p, eye)), material);
    if (eye !== "mono") mesh.layers.set(eye === "left" ? 1 : 2);
    mesh.renderOrder = -1;
    group.add(mesh);
  }
  if (shape !== "flat") return null;
  const proxy = new THREE.Mesh(base(), new THREE.MeshBasicMaterial({ visible: false }));
  group.add(proxy);
  return proxy;
}

export class ScenePlayer {
  /** rig-local, under `eyes` */
  readonly group = new THREE.Group();
  /** an invisible stand-in for raycasts on the flat screen (stereo meshes sit on eye layers), null on spheres */
  hitProxy: THREE.Mesh | null = null;
  readonly scene: SceneDetail;
  readonly video: HTMLVideoElement;
  private readonly o: ScenePlayerOptions;
  private readonly texture: THREE.VideoTexture;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly guess: Projection;
  private projection: Projection;
  private readonly tracker: ProgressTracker;
  private readonly log: (...a: unknown[]) => void;
  private triedFallback = false;
  private soundBlocked = false;
  private error: string | null = null;
  private stopped = false;
  private lastVideoTime = -1;
  private volume: number;
  private builtFor = "";
  private auto: boolean;
  private fovGuess = 190;
  /** m towards the viewer (thumbstick), kept with the scene */
  private zoom = 0;
  /** the sound through Web Audio, once the app's audio context runs (see routeSound) */
  private sound: SpatialSound | null = null;
  private soundFailed = false;
  private keyGuess: KeyMode = "none";
  private tuning = false;
  private keyMaterial: THREE.ShaderMaterial | null = null;
  /** the scene's stored view, as changed in this session */
  private sceneView: SceneView;
  private readonly writer: SceneViewWriter;

  constructor(o: ScenePlayerOptions) {
    this.o = o;
    this.scene = o.scene;
    this.log = o.log ?? (() => undefined);
    const s = o.scene;
    this.guess = guessProjection({ width: s.width, height: s.height, names: [...s.fileNames, s.title], tags: s.tags.map((t) => t.name) });
    this.sceneView = { ...(s.view ?? {}) };
    this.writer = new SceneViewWriter((value) => o.source.saveSceneField(s.id, VIEW_FIELD, value), 1500, this.log);
    // a choice from before 0.10, kept in this browser: moves to the scene
    const legacy = this.sceneView.projection ? null : loadOverride(o.storage, s.id);
    if (legacy) {
      this.storeView({ projection: legacy });
      clearOverride(o.storage, s.id);
    }
    this.projection = this.sceneView.projection ?? this.guess;
    this.zoom = clampZoom(this.projection, this.sceneView.zoom ?? 0);
    this.fovGuess = guessFov({ names: [...s.fileNames, s.title], tags: s.tags.map((t) => t.name) });
    this.keyGuess = guessKey({ names: [...s.fileNames, s.title], tags: s.tags.map((t) => t.name) }, this.projection);
    this.auto = !this.sceneView.projection;
    this.tracker = new ProgressTracker(s.id, o.source, o.prefs, this.log);
    this.volume = readVolume(o.storage);

    const v = document.createElement("video");
    v.crossOrigin = "use-credentials";
    v.playsInline = true;
    v.preload = "auto";
    v.volume = this.volume;
    this.video = v;
    this.texture = new THREE.VideoTexture(v);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false });

    const changed = () => o.onChange();
    // ratechange: another plugin (following stashXR.playback()) may slow the video down
    for (const ev of ["playing", "pause", "waiting", "seeked", "durationchange", "volumechange", "canplay", "ratechange"]) v.addEventListener(ev, changed);
    v.addEventListener("loadedmetadata", () => {
      if (o.startSec >= 1 && Math.abs(v.currentTime - o.startSec) > 1) v.currentTime = o.startSec;
      this.build();
      changed();
    });
    // after stop() the element is emptied (currentTime 0): nothing more to save
    v.addEventListener("pause", () => {
      if (!this.stopped) void this.tracker.flush(this.sample());
    });
    v.addEventListener("ended", () => {
      if (!this.stopped) void this.tracker.flush(this.sample());
      changed();
    });
    v.addEventListener("error", () => this.onError());

    this.build();
    if (!s.stream) {
      this.error = "This scene has no stream.";
      return;
    }
    v.src = o.startSec >= 1 ? `${s.stream}#t=${Math.floor(o.startSec)}` : s.stream;
    this.play();
  }

  private sample(): PlaybackSample {
    const v = this.video;
    return { nowMs: performance.now(), timeSec: v.currentTime || 0, durationSec: this.duration(), playing: !v.paused && !v.ended && v.readyState >= 3 };
  }

  private duration(): number {
    const d = this.video.duration;
    return Number.isFinite(d) && d > 0 ? d : (this.scene.durationSec ?? 0);
  }

  /** play(), falling back to muted when sound needs a click the browser did not count */
  private play(): void {
    const v = this.video;
    v.play().catch((err: unknown) => {
      if (this.stopped || (err as { name?: string })?.name !== "NotAllowedError" || v.muted) {
        if ((err as { name?: string })?.name !== "AbortError") this.log("[webxr] play() failed", err);
        return;
      }
      v.muted = true;
      this.soundBlocked = true;
      this.o.onChange();
      v.play().catch((e) => this.log("[webxr] muted play() failed", e));
    });
  }

  private onError(): void {
    if (this.stopped) return;
    const code = this.video.error?.code;
    this.log("[webxr] video error", code, this.video.error?.message);
    if (this.triedFallback) {
      this.error = "The scene could not be played in VR (format not supported by this browser).";
      this.o.onChange();
      return;
    }
    void this.useTranscode();
  }

  /**
   * Switches to stash's transcoded stream (MP4 first), once: after a media
   * error, or when the picture watch saw audio without a picture. Resolves
   * whether it switched.
   */
  useTranscode(): Promise<boolean> {
    if (this.triedFallback || this.stopped) return Promise.resolve(false);
    this.triedFallback = true;
    const at = this.video.currentTime || this.o.startSec;
    return this.o.source
      .sceneStreams(this.scene.id)
      .then((streams) => {
        if (this.stopped) return false;
        const pick = pickTranscode(streams, this.scene.stream ?? "");
        if (!pick) throw new Error("no transcoded stream");
        this.transcodeLabel = pick.label || pick.url;
        this.video.src = at >= 1 ? `${pick.url}#t=${Math.floor(at)}` : pick.url;
        this.play();
        return true;
      })
      .catch((err) => {
        this.log("[webxr] no fallback stream", err);
        this.error = "The scene could not be played in VR (format not supported by this browser).";
        this.o.onChange();
        return false;
      });
  }

  /** the transcode in use, for the readout; null on the direct stream */
  transcodeLabel: string | null = null;

  /** the media-layer fallback: a hole where the screen is (true) or the video texture (false) */
  setPunch(on: boolean): void {
    this.punch = on;
    this.applyMaterial();
  }

  /** the cut-out in use: the scene's choice, else the guess (alpha-packed fisheye files) */
  keyMode(): KeyMode {
    return this.sceneView.key ?? this.keyGuess;
  }

  chroma(): ChromaSettings {
    return this.sceneView.chroma ?? DEFAULT_CHROMA;
  }

  /** a cut-out is in use: the room (hall or passthrough) shows around the performers */
  keyed(): boolean {
    return !this.punch && activeKey(this.keyMode(), this.projection) !== "none";
  }

  /** the picture's material: the media layer's hole, the keying shader, or the plain video */
  private applyMaterial(): void {
    if (this.punch) return setPictureMaterial(this.group, PUNCH_MATERIAL);
    const mode = activeKey(this.keyMode(), this.projection);
    if (mode === "none") return setPictureMaterial(this.group, this.material);
    const c = this.chroma();
    this.keyMaterial ??= new THREE.ShaderMaterial({
      uniforms: { map: { value: this.texture }, mode: { value: 0 }, keyColor: { value: new THREE.Vector3() }, similarity: { value: 0 }, smoothness: { value: 0 }, spill: { value: 0 } },
      vertexShader: KEY_VERTEX,
      fragmentShader: KEY_FRAGMENT,
      // drawn in the opaque pass right after the hall (render order -2 / -1),
      // over it whatever its depth: the 12 m sphere lies outside the 4.2 m
      // hall, whose walls and floor would hide it. The console and the rest
      // come later and test depth as usual. Blended by hand (three only
      // blends NormalBlending in its transparent pass); the alpha channel
      // stays right for passthrough.
      transparent: false,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      toneMapped: false,
    });
    const u = this.keyMaterial.uniforms;
    u.mode!.value = mode === "alpha" ? 1 : 2;
    (u.keyColor!.value as THREE.Vector3).set(...hexRgb(c.color));
    u.similarity!.value = c.similarity;
    u.smoothness!.value = c.smoothness;
    u.spill!.value = c.spill;
    setPictureMaterial(this.group, this.keyMaterial);
  }
  private punch = false;

  /** (re)builds the meshes for the projection and the frame's aspect */
  private build(): void {
    const v = this.video;
    const w = v.videoWidth || this.scene.width || 1920;
    const h = v.videoHeight || this.scene.height || 1080;
    const key = `${this.projection}:${w}x${h}:${this.fov()}`;
    if (key === this.builtFor) return;
    this.builtFor = key;
    // the meshes go back to the plain material first: building frees every other one
    setPictureMaterial(this.group, this.material);
    this.hitProxy = buildProjection(this.group, this.material, this.projection, w, h, this.fov());
    this.applyMaterial();
  }

  private clearMeshes(): void {
    clearProjection(this.group, this.material);
    this.hitProxy = null;
  }

  /** texture uploads so far, for the readout */
  uploads(): number {
    return this.texture.version;
  }

  currentProjection(): Projection {
    return this.projection;
  }

  /** m towards the viewer: the app moves the group by this (times the AR scale) */
  zoomM(): number {
    return this.zoom;
  }

  /** the thumbstick: dm metres closer (negative: away); kept with the scene */
  zoomBy(dm: number): void {
    const before = Math.round(this.zoom * 10);
    this.zoom = clampZoom(this.projection, this.zoom + dm);
    this.storeView({ zoom: Math.abs(this.zoom) < 0.05 ? undefined : Math.round(this.zoom * 100) / 100 });
    if (Math.round(this.zoom * 10) !== before) this.o.onChange();
  }

  /** spatial sound (stays with the scene) unless the scene says original */
  spatial(): boolean {
    return this.sceneView.spatialAudio !== false;
  }

  /**
   * Routes the video's sound through Web Audio (once; the app calls it while
   * its context runs). If that fails the element keeps playing as before.
   */
  routeSound(ctx: AudioContext): void {
    // a scene set to original sound is never routed: should Web Audio fail on
    // some headset, that setting gives the element's own sound back
    if (this.sound || this.soundFailed || this.stopped || !this.spatial()) return;
    try {
      this.sound = new SpatialSound(ctx, this.video);
      this.o.onChange();
    } catch (err) {
      this.soundFailed = true;
      this.log("[webxr] spatial sound unavailable", err);
    }
  }

  /** every frame: the head in the rig's frame (m, unscaled); k: the AR scale */
  updateSound(head: HeadPose, k: number): void {
    if (!this.sound) return;
    if (!this.spatial()) return this.sound.set(ORIGINAL_MIX);
    const flat =
      shapeOf(this.projection) === "flat"
        ? (() => {
            const spec = this.screenLocal();
            return { z: spec.centre.z * k, widthM: spec.widthM * k, refDist: FLAT.dist * k };
          })()
        : null;
    this.sound.set(channelMix(head, flat));
  }

  /** a fisheye's lens: the scene's choice, else what its names say */
  fov(): number {
    return this.sceneView.fov ?? this.fovGuess;
  }

  /**
   * passthrough while this scene plays, as kept with the scene; an
   * alpha-packed file without a choice plays in the room; null: as the room is
   */
  passthrough(): boolean | null {
    if (this.sceneView.passthrough !== undefined) return this.sceneView.passthrough;
    return activeKey(this.keyMode(), this.projection) === "alpha" ? true : null;
  }

  /** keeps this scene's passthrough choice with the scene */
  setPassthrough(on: boolean): void {
    this.storeView({ passthrough: on });
    this.o.onChange();
  }

  /** whether the player fills the view (sphere): the room is hidden then */
  immersive(): boolean {
    return shapeOf(this.projection) !== "flat";
  }

  /** what screen() reports, rig-local to `eyes` */
  screenLocal(): ReturnType<typeof screenSpec> & { frameRect: Rect } {
    const w = this.video.videoWidth || this.scene.width || 0;
    const h = this.video.videoHeight || this.scene.height || 0;
    // zoomed: the screen (or the sphere's stand-in plane ahead) moved towards the viewer
    const spec = zoomedSpec(this.projection, screenSpec(this.projection, w, h, this.fov()), this.zoom);
    return { ...spec, frameRect: frameRect(this.projection, w, h, this.fov()) };
  }

  /** what gaze() measures against: the real projection; the ray comes in this.group's frame */
  gazePicture(): GazePicture {
    return { projection: this.projection, width: this.video.videoWidth || this.scene.width || 0, height: this.video.videoHeight || this.scene.height || 0, fov: this.fov() };
  }

  view(): PlayerView {
    const v = this.video;
    return {
      sceneId: this.scene.id,
      title: this.scene.title,
      markers: this.scene.markers,
      durationSec: Math.floor(this.duration()),
      timeSec: Math.floor(v.currentTime || 0),
      playing: !v.paused && !v.ended,
      buffering: !v.paused && !v.ended && v.readyState < 3 && !this.error,
      error: this.error,
      volume: this.volume,
      muted: v.muted && !this.soundBlocked,
      soundBlocked: this.soundBlocked,
      projection: this.projection,
      auto: this.auto,
      fov: this.fov(),
      zoom: this.zoom,
      sound: this.sound ? (this.spatial() ? "spatial" : "original") : null,
      key: this.keyMode(),
      chroma: this.chroma(),
      tuning: this.tuning,
      ...(Math.abs((v.playbackRate || 1) - 1) > 0.001 ? { rate: v.playbackRate } : {}),
    };
  }

  private seek(sec: number): void {
    const d = this.duration();
    const t = Math.max(0, d > 0 ? Math.min(d - 0.5, sec) : sec);
    this.video.currentTime = t;
    this.o.onChange();
  }

  /** a console control (hideConsole is the app's) */
  command(c: PlayerCmd, value?: number): void {
    const v = this.video;
    switch (c.cmd) {
      case "toggle":
        if (v.paused || v.ended) {
          if (v.ended) v.currentTime = 0;
          this.play();
        } else v.pause();
        return;
      case "skip":
        this.seek((v.currentTime || 0) + c.delta);
        return;
      case "seek":
        this.seek(c.sec);
        if (v.paused) this.play();
        return;
      case "seekBar":
        if (value !== undefined) this.seek(value * this.duration());
        return;
      case "volumeBar":
        if (value === undefined) return;
        this.volume = Math.round(value * 20) / 20;
        v.volume = this.volume;
        if (this.volume > 0 && v.muted) {
          v.muted = false;
          this.soundBlocked = false;
        }
        try {
          this.o.storage?.setItem(VOLUME_KEY, String(this.volume));
        } catch {
          // not kept
        }
        this.o.onChange();
        return;
      case "mute":
        if (this.soundBlocked || v.muted) {
          v.muted = false;
          this.soundBlocked = false;
          // this click is a fresh user activation: sound is allowed now
          if (v.paused) this.play();
        } else v.muted = true;
        this.o.onChange();
        return;
      case "projection": {
        this.projection = nextProjection(this.projection);
        this.zoom = clampZoom(this.projection, this.zoom);
        this.keyGuess = guessKey({ names: [...this.scene.fileNames, this.scene.title], tags: this.scene.tags.map((t) => t.name) }, this.projection);
        // the guess itself is not stored, so a better guess later still wins
        this.storeView({ projection: this.projection === this.guess ? undefined : this.projection });
        this.auto = this.projection === this.guess;
        this.build();
        this.o.onChange();
        return;
      }
      case "key": {
        const key = nextKeyMode(this.keyMode());
        this.storeView({ key });
        if (key !== "chroma") this.tuning = false;
        this.applyMaterial();
        this.o.onChange();
        return;
      }
      case "tuneKey":
        this.tuning = !this.tuning;
        this.o.onChange();
        return;
      case "keyColor":
        this.storeView({ chroma: { ...this.chroma(), color: nextKeyColor(this.chroma().color) } });
        this.applyMaterial();
        this.o.onChange();
        return;
      case "chroma":
        if (value === undefined) return;
        this.storeView({ chroma: { ...this.chroma(), [c.field]: chromaFromBar(c.field, value) } });
        this.applyMaterial();
        this.o.onChange();
        return;
      case "resetZoom":
        this.zoom = 0;
        this.storeView({ zoom: undefined });
        this.o.onChange();
        return;
      case "lens": {
        const fov = nextFov(this.fov());
        this.storeView({ fov: fov === this.fovGuess ? undefined : fov });
        this.build();
        this.o.onChange();
        return;
      }
      case "sound":
        this.storeView({ spatialAudio: this.spatial() ? false : undefined });
        this.o.onChange();
        return;
      case "hideConsole":
      case "passthrough":
        // the app's: it knows the room's passthrough
        return;
    }
  }

  /** every XR frame: progress, and a fresh texture when the video moved on */
  frame(): void {
    if (this.stopped) return;
    const v = this.video;
    // requestVideoFrameCallback may not fire while the page is behind an immersive session
    if (v.readyState >= 2 && v.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = v.currentTime;
      this.texture.needsUpdate = true;
    }
    this.tracker.update(this.sample());
  }

  /** changes the scene's stored view (written to stash shortly after) */
  private storeView(patch: Partial<SceneView>): void {
    const next: SceneView = { ...this.sceneView, ...patch };
    for (const k of Object.keys(next) as (keyof SceneView)[]) if (next[k] === undefined) delete next[k];
    this.sceneView = next;
    // the detail the console holds: reopening the scene shows the same
    this.scene.view = Object.keys(next).length ? { ...next } : null;
    this.writer.set(next);
  }

  /** saves progress, stops the video and frees the GPU side; resolves once saved */
  async stop(): Promise<void> {
    if (this.stopped) return;
    const viewSaved = this.writer.flush();
    const saved = this.tracker.flush(this.sample());
    this.stopped = true;
    const v = this.video;
    v.pause();
    v.removeAttribute("src");
    v.load();
    this.clearMeshes();
    this.texture.dispose();
    this.material.dispose();
    this.keyMaterial?.dispose();
    this.sound?.dispose();
    await Promise.all([saved, viewSaved]);
  }
}
