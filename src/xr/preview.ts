// The hovered cover's preview: stash's generated preview clip (the same one
// its scene wall plays on hover) on a video texture laid over the card. One
// <video> for the whole room, started after a short dwell so sweeping the ray
// across the shelf doesn't start a dozen downloads. Sound follows stash's own
// "sound on preview" setting. A scene without a generated preview (404) just
// keeps its still cover.
import * as THREE from "three";
import { CARD_H, CARD_W, coverCrop } from "../room/shelfLayout.ts";

const DWELL_MS = 280;

export class PreviewPlayer {
  readonly mesh: THREE.Mesh;
  /** stash's soundOnPreview */
  sound = false;
  private readonly video: HTMLVideoElement;
  private readonly texture: THREE.VideoTexture;
  private readonly material: THREE.MeshBasicMaterial;
  private wanted: { key: number; url: string } | null = null;
  private loadedKey = -1;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    const v = document.createElement("video");
    v.crossOrigin = "use-credentials";
    v.loop = true;
    v.playsInline = true;
    v.preload = "auto";
    v.muted = true;
    this.video = v;
    this.texture = new THREE.VideoTexture(v);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W, CARD_H), this.material);
    this.mesh.visible = false;
    v.addEventListener("loadedmetadata", () => this.fit());
    v.addEventListener("playing", () => {
      if (this.wanted?.key === this.loadedKey) this.mesh.visible = true;
    });
    v.addEventListener("error", () => (this.mesh.visible = false));
  }

  /** the card under the ray changed; key identifies the card, null = none */
  target(key: number | null, url: string | null): void {
    if (key !== null && url && this.wanted?.key === key && this.wanted.url === url) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.stop();
    if (key === null || !url) {
      this.wanted = null;
      return;
    }
    this.wanted = { key, url };
    this.timer = setTimeout(() => this.start(), DWELL_MS);
  }

  /** which card the preview belongs to while it shows, else -1 */
  showing(): number {
    return this.mesh.visible && this.wanted ? this.wanted.key : -1;
  }

  private start(): void {
    this.timer = null;
    const w = this.wanted;
    if (!w) return;
    const v = this.video;
    this.loadedKey = w.key;
    v.src = w.url;
    v.muted = !this.sound;
    v.play().catch(() => {
      // sound may be refused without a fresh user activation: play muted then
      if (this.wanted !== w || v.muted) return;
      v.muted = true;
      void v.play().catch(() => {});
    });
  }

  private stop(): void {
    this.mesh.visible = false;
    this.loadedKey = -1;
    const v = this.video;
    if (!v.getAttribute("src")) return;
    v.pause();
    v.removeAttribute("src");
    v.load();
  }

  /** stash previews are 16:9 mostly; crop like the covers (SBS: left eye) */
  private fit(): void {
    const { videoWidth: w, videoHeight: h } = this.video;
    if (!w || !h) return;
    const c = coverCrop(w, h);
    this.texture.repeat.set(c.sw / w, c.sh / h);
    this.texture.offset.set(c.sx / w, 1 - (c.sy + c.sh) / h);
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.wanted = null;
    this.stop();
    this.texture.dispose();
    this.material.dispose();
    this.mesh.geometry.dispose();
  }
}
