// The video readout panel: a small canvas quad 2 m away, 40° to the left at
// eye height, facing the eyes, drawn over everything (also inside a 180° /
// 360° sphere). Shown when the plugin setting asks for it, or on its own
// while a problem lasts (play/videoDebug.ts). Redrawn at most 4 times a second.
import * as THREE from "three";
import { VideoStats, srcOriginOf, type VideoProbe } from "../play/videoDebug.ts";

const W = 1024;
const H = 560;
const WIDTH_M = 0.9;
const DIST = 2.0;
const AZIMUTH = (40 * Math.PI) / 180;

export interface ElementFacts {
  found: boolean;
  readyState: number;
  networkState: number;
  currentTime: number;
  paused: boolean;
  ended: boolean;
  muted: boolean;
  videoWidth: number;
  videoHeight: number;
  errorCode: number;
  srcOrigin: string;
  crossOriginAttr: string | null;
  connected: boolean;
  cssBox: string;
}

/** what a <video> element says about itself, null-safe */
export function elementFacts(v: HTMLVideoElement | null): ElementFacts {
  if (!v) {
    return { found: false, readyState: 0, networkState: 0, currentTime: 0, paused: true, ended: false, muted: false, videoWidth: 0, videoHeight: 0, errorCode: 0, srcOrigin: "none", crossOriginAttr: null, connected: false, cssBox: "" };
  }
  let cssBox = "";
  try {
    if (v.isConnected) {
      const r = v.getBoundingClientRect();
      const cs = getComputedStyle(v);
      cssBox = `${Math.round(r.width)}x${Math.round(r.height)}${cs.display === "none" ? " display:none" : ""}${cs.visibility === "hidden" ? " hidden" : ""}`;
    }
  } catch {
    // no layout
  }
  return {
    found: true,
    readyState: v.readyState,
    networkState: v.networkState,
    currentTime: v.currentTime || 0,
    paused: v.paused,
    ended: v.ended,
    muted: v.muted,
    videoWidth: v.videoWidth,
    videoHeight: v.videoHeight,
    errorCode: v.error?.code ?? 0,
    srcOrigin: srcOriginOf(v.currentSrc || v.src, location.origin),
    crossOriginAttr: v.getAttribute("crossorigin"),
    connected: v.isConnected,
    cssBox,
  };
}

export class VideoDebugPanel {
  readonly mesh: THREE.Mesh;
  readonly stats = new VideoStats();
  private readonly canvas = document.createElement("canvas");
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private lastDraw = 0;
  private lastProbe: VideoProbe | null = null;

  constructor() {
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext("2d");
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false, depthTest: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(WIDTH_M, (WIDTH_M * H) / W), mat);
    this.mesh.position.set(-Math.sin(AZIMUTH) * DIST, 0, -Math.cos(AZIMUTH) * DIST);
    this.mesh.rotation.set(0, AZIMUTH, 0);
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
  }

  /** every frame with a video (probe), or null when none plays; `always` = the setting */
  frame(probe: VideoProbe | null, always: boolean, nowMs: number): void {
    if (!probe) {
      this.mesh.visible = false;
      this.lastProbe = null;
      return;
    }
    this.stats.sample(probe, nowMs);
    this.lastProbe = probe;
    // a fallback in use shows too: the next headset try has to tell which one it took
    this.mesh.visible = always || probe.fallback !== "none" || this.stats.persistentProblem(nowMs) !== null;
    if (this.mesh.visible && nowMs - this.lastDraw >= 250) {
      this.lastDraw = nowMs;
      this.draw(nowMs);
    }
  }

  /** the readout as text, for the console log */
  text(nowMs: number): string {
    return this.lastProbe ? this.stats.lines(this.lastProbe, nowMs).join("\n") : "";
  }

  private draw(nowMs: number): void {
    const ctx = this.ctx;
    const p = this.lastProbe;
    if (!ctx || !p) return;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "rgba(10, 14, 20, 0.88)";
    ctx.beginPath();
    ctx.roundRect(0, 0, W, H, 24);
    ctx.fill();
    const lines = this.stats.lines(p, nowMs);
    ctx.textBaseline = "top";
    lines.forEach((line, i) => {
      const bad = /PROBLEM|NONE|NOT FOUND|ERROR|STILL|HIDDEN|AUDIO ONLY|FRAMES STOPPED|BLACK|refused|error:/.test(line);
      ctx.fillStyle = i === 0 ? "#9fd3ff" : bad ? "#ffb4a8" : "#e8edf0";
      ctx.font = `${i === 0 ? "600 " : ""}26px system-ui, sans-serif`;
      ctx.fillText(line, 24, 18 + i * 36, W - 48);
    });
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.texture.dispose();
  }
}
