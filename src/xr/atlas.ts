// All cover cards share one texture: a 2048 x 2048 canvas atlas of 256 x 144
// cells (shelfLayout.ts). Screenshots are fetched, decoded, cropped into
// their cell and released straight away, a few at a time, so a page of 112
// full-size screenshots never sits decoded in memory at once (the Pico has
// little to spare). Uploads to the GPU are batched: at most a few per second.
import * as THREE from "three";
import { ATLAS, CELL_H, CELL_W, cellRect, coverCrop } from "../room/shelfLayout.ts";

const CONCURRENCY = 4;
const UPLOAD_EVERY_MS = 250;

type Source = ImageBitmap | HTMLImageElement;

async function decode(url: string, signal: AbortSignal): Promise<Source> {
  if (typeof createImageBitmap === "function") {
    const res = await fetch(url, { credentials: "same-origin", signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return createImageBitmap(await res.blob());
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image failed"));
    img.src = url;
  });
}

function release(src: Source): void {
  if ("close" in src) src.close();
  else src.src = "";
}

export class CoverAtlas {
  readonly texture: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  /** cell -> the url it shows or is loading */
  private readonly want = new Map<number, string | null>();
  private readonly queue: { cell: number; url: string }[] = [];
  private active = 0;
  private dirty = false;
  private lastUpload = 0;
  private readonly abort = new AbortController();
  /** called when a cell's picture arrived (for the hero card) */
  onCell: ((cell: number) => void) | null = null;
  /** an empty card's color */
  private readonly empty: string;

  constructor(maxAnisotropy: number, empty = "#d9e0e5") {
    this.empty = empty;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = ATLAS;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("webxr: no 2D canvas");
    this.ctx = ctx;
    ctx.fillStyle = empty;
    ctx.fillRect(0, 0, ATLAS, ATLAS);
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = maxAnisotropy;
  }

  get canvas(): HTMLCanvasElement {
    return this.ctx.canvas;
  }

  /** where each cell's crop centres (portraits: near the top) */
  private readonly focus = new Map<number, number>();

  /** shows `url` in `cell` (null: an empty card), cropped about focusY */
  set(cell: number, url: string | null, focusY = 0.5): void {
    if (this.want.get(cell) === url && this.focus.get(cell) === focusY) return;
    this.want.set(cell, url);
    this.focus.set(cell, focusY);
    const r = cellRect(cell);
    this.ctx.fillStyle = this.empty;
    this.ctx.fillRect(r.x, r.y, r.w, r.h);
    this.dirty = true;
    if (url) {
      this.queue.push({ cell, url });
      this.pump();
    }
  }

  private pump(): void {
    while (this.active < CONCURRENCY && this.queue.length) {
      const job = this.queue.shift()!;
      if (this.want.get(job.cell) !== job.url) continue; // replaced meanwhile
      this.active++;
      decode(job.url, this.abort.signal)
        .then((src) => {
          if (this.want.get(job.cell) === job.url) this.draw(job.cell, src);
          release(src);
        })
        .catch(() => {
          // a missing screenshot stays an empty card
        })
        .finally(() => {
          this.active--;
          this.pump();
        });
    }
  }

  private draw(cell: number, src: Source): void {
    const w = "naturalWidth" in src ? src.naturalWidth : src.width;
    const h = "naturalHeight" in src ? src.naturalHeight : src.height;
    if (!w || !h) return;
    const c = coverCrop(w, h, this.focus.get(cell) ?? 0.5);
    const r = cellRect(cell);
    this.ctx.drawImage(src, c.sx, c.sy, c.sw, c.sh, r.x, r.y, CELL_W, CELL_H);
    this.dirty = true;
    this.onCell?.(cell);
  }

  /** uploads changes, at most every UPLOAD_EVERY_MS; call every frame */
  tick(nowMs: number): void {
    if (!this.dirty || nowMs - this.lastUpload < UPLOAD_EVERY_MS) return;
    this.dirty = false;
    this.lastUpload = nowMs;
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.abort.abort();
    this.queue.length = 0;
    this.texture.dispose();
  }
}
