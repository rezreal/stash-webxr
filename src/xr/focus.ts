// Focus mode's video screen: ANOTHER plugin's page <video> (stash's
// video.vjs-tech, driven by that plugin) on the in-VR player's meshes. It
// only displays: no playback, no progress, no controls. video() is read
// every frame, since stash's player can swap its element; the texture
// follows. The projection is guessed like library playback (scene details
// from stash, the frame's size) and the per-scene override (the console's
// View button in library playback) still wins.
import * as THREE from "three";
import type { FocusVideoOptions, Rect } from "../contract.ts";
import { frameRect } from "../play/focus.ts";
import { guessProjection, loadOverride, screenSpec, shapeOf, type Projection, type StorageLike } from "../play/projection.ts";
import type { SceneDetail, SceneSource } from "../stash/scenes.ts";
import { buildProjection, clearProjection } from "./player.ts";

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
  private builtFor = "";
  private lastVideoTime = -1;
  private disposed = false;

  constructor(request: FocusVideoOptions, source: SceneSource, storage: StorageLike | undefined, log: (...a: unknown[]) => void) {
    this.request = request;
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
    if (this.override) return this.override;
    const d = this.detail;
    return guessProjection({ width: w, height: h, names: d ? [...d.fileNames, d.title] : [], tags: d ? d.tags.map((t) => t.name) : [] });
  }

  /** every XR frame: follow the element, rebuild on a new size or guess, a fresh texture when it moved on */
  frame(): void {
    if (this.disposed) return;
    const v = this.video();
    if (v !== this.el) {
      this.el = v;
      this.texture?.dispose();
      this.texture = v ? new THREE.VideoTexture(v) : null;
      if (this.texture) this.texture.colorSpace = THREE.SRGBColorSpace;
      this.lastVideoTime = -1;
    }
    const { w, h } = this.size();
    const p = this.pickProjection(w, h);
    const key = `${p}:${w}x${h}`;
    if (key !== this.builtFor) {
      this.builtFor = key;
      this.projection = p;
      buildProjection(this.group, this.material, p, w, h);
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

  /** the element shown now, for the readout */
  element(): HTMLVideoElement | null {
    return this.el;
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
    return { ...screenSpec(this.projection, w, h), frameRect: frameRect(this.projection, w, h) };
  }

  /** frees the GPU side; the page's video is not touched */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    clearProjection(this.group, this.material);
    this.texture?.dispose();
    this.material.dispose();
    this.el = null;
  }
}
