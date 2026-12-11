// What the picture watch (play/pictureWatch.ts) samples from a <video>:
// decoded frames, and an 8 x 8 drawImage once a second to see whether its
// frames are readable at all (black, or tainted by a cross-origin src).
import type { PictureSample } from "../play/pictureWatch.ts";

export function decodedFrames(v: HTMLVideoElement): number | null {
  try {
    const q = v.getVideoPlaybackQuality?.();
    if (q && typeof q.totalVideoFrames === "number") return q.totalVideoFrames;
  } catch {
    // not supported
  }
  const w = (v as unknown as { webkitDecodedFrameCount?: number }).webkitDecodedFrameCount;
  return typeof w === "number" ? w : null;
}

export class PixelProbe {
  private readonly canvas = document.createElement("canvas");
  private readonly ctx: CanvasRenderingContext2D | null;
  private last: PictureSample["pixels"] = "unknown";
  private lastAt = 0;

  constructor() {
    this.canvas.width = 8;
    this.canvas.height = 8;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
  }

  /** at most once a second; the last result in between */
  probe(v: HTMLVideoElement | null, nowMs: number): PictureSample["pixels"] {
    if (!v || !this.ctx || v.readyState < 2 || !v.videoWidth) return (this.last = "unknown");
    if (nowMs - this.lastAt < 1000) return this.last;
    this.lastAt = nowMs;
    try {
      this.ctx.drawImage(v, 0, 0, 8, 8);
      const d = this.ctx.getImageData(0, 0, 8, 8).data;
      let max = 0;
      for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i]!, d[i + 1]!, d[i + 2]!);
      this.last = max < 10 ? "black" : "content";
    } catch (err) {
      this.last = (err as { name?: string })?.name === "SecurityError" ? "tainted" : "unknown";
    }
    return this.last;
  }
}
