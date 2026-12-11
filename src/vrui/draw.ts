// Paints the widgets of a view onto the panel canvas. Thumbnails come from
// an ImageCache that asks for a redraw when an image arrives. Calm palette:
// dark translucent-looking panel, one accent colour, no pure white.
import { formatDuration, stars } from "../stash/scenes.ts";
import { CANVAS_H, CANVAS_W, type Rect, type Tone, type Widget } from "./widgets.ts";

const C = {
  panel: "#11161c",
  panelEdge: "#2a3440",
  side: "#0c1015",
  button: "#1d2630",
  buttonHover: "#2b3846",
  active: "#24506e",
  primary: "#2f7fb3",
  primaryHover: "#3a95d0",
  text: "#e8edf2",
  muted: "#93a3b3",
  accent: "#7cc4f0",
  error: "#f08080",
  disabled: "#55606b",
  tileBg: "#0a0d11",
  focus: "#7cc4f0",
};

const FONT = `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

export class ImageCache {
  private readonly images = new Map<string, HTMLImageElement | "error">();
  private readonly onLoad: () => void;
  private readonly max: number;
  constructor(onLoad: () => void, max = 160) {
    this.onLoad = onLoad;
    this.max = max;
  }

  get(url: string): HTMLImageElement | undefined {
    const hit = this.images.get(url);
    if (hit === "error") return undefined;
    if (hit) {
      // refresh LRU order
      this.images.delete(url);
      this.images.set(url, hit);
      return hit.complete && hit.naturalWidth > 0 ? hit : undefined;
    }
    const img = new Image();
    // a cross-origin image would taint the canvas and break the texture upload
    try {
      if (new URL(url, location.href).origin !== location.origin) img.crossOrigin = "use-credentials";
    } catch {
      // relative or odd URL: same origin
    }
    img.decoding = "async";
    img.onload = () => this.onLoad();
    img.onerror = () => {
      this.images.set(url, "error");
      this.onLoad();
    };
    img.src = url;
    this.images.set(url, img);
    while (this.images.size > this.max) {
      const oldest = this.images.keys().next().value as string;
      this.images.delete(oldest);
    }
    return undefined;
  }
}

function roundRect(ctx: CanvasRenderingContext2D, r: Rect, radius: number): void {
  const rr = Math.min(radius, r.w / 2, r.h / 2);
  ctx.beginPath();
  ctx.moveTo(r.x + rr, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, rr);
  ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, rr);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y, rr);
  ctx.arcTo(r.x, r.y, r.x + r.w, r.y, rr);
  ctx.closePath();
}

function toneColor(t: Tone | undefined): string {
  return t === "muted" ? C.muted : t === "accent" ? C.accent : t === "error" ? C.error : C.text;
}

/** words into at most maxLines lines of width w; the last one ellipsised */
function wrap(ctx: CanvasRenderingContext2D, text: string, w: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let cur = "";
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i]!;
    if (ctx.measureText(next).width <= w || !cur) {
      cur = next;
      continue;
    }
    lines.push(cur);
    cur = words[i]!;
    if (lines.length === maxLines) {
      cur = "";
      break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  const truncated = lines.join(" ").length < words.join(" ").length;
  const last = lines.length - 1;
  if (last >= 0 && (truncated || ctx.measureText(lines[last]!).width > w)) {
    let l = lines[last]!;
    while (l.length > 1 && ctx.measureText(l + "…").width > w) l = l.slice(0, -1);
    lines[last] = l + "…";
  }
  return lines;
}

function text(ctx: CanvasRenderingContext2D, s: string, r: Rect, size: number, opts: { color?: string; bold?: boolean; align?: "left" | "center" | "right"; maxLines?: number; middle?: boolean } = {}): void {
  ctx.font = `${opts.bold ? "600 " : ""}${size}px ${FONT}`;
  ctx.fillStyle = opts.color ?? C.text;
  ctx.textAlign = opts.align ?? "left";
  ctx.textBaseline = "middle";
  const lh = Math.ceil(size * 1.3);
  const lines = wrap(ctx, s, r.w, opts.maxLines ?? 1);
  const total = lines.length * lh;
  const top = opts.middle ? r.y + (r.h - total) / 2 : r.y;
  const x = opts.align === "center" ? r.x + r.w / 2 : opts.align === "right" ? r.x + r.w : r.x;
  lines.forEach((l, i) => ctx.fillText(l, x, top + lh * i + lh / 2));
}

/** draws img into r like CSS object-fit: cover */
function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, r: Rect): void {
  const s = Math.max(r.w / img.naturalWidth, r.h / img.naturalHeight);
  const sw = r.w / s;
  const sh = r.h / s;
  ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, r.x, r.y, r.w, r.h);
}

function imageBox(ctx: CanvasRenderingContext2D, images: ImageCache, url: string | null, r: Rect, radius: number): void {
  ctx.save();
  roundRect(ctx, r, radius);
  ctx.clip();
  ctx.fillStyle = C.tileBg;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  const img = url ? images.get(url) : undefined;
  if (img) cover(ctx, img, r);
  ctx.restore();
}

export function drawPanel(ctx: CanvasRenderingContext2D, widgets: readonly Widget[], hovered: ReadonlySet<Widget>, images: ImageCache): void {
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.fillStyle = C.panel;
  roundRect(ctx, { x: 0, y: 0, w: CANVAS_W, h: CANVAS_H }, 36);
  ctx.fill();
  ctx.fillStyle = C.side;
  ctx.fillRect(0, 0, 368, CANVAS_H);
  ctx.strokeStyle = C.panelEdge;
  ctx.lineWidth = 6;
  roundRect(ctx, { x: 3, y: 3, w: CANVAS_W - 6, h: CANVAS_H - 6 }, 34);
  ctx.stroke();

  for (const w of widgets) {
    const hover = hovered.has(w);
    switch (w.kind) {
      case "button": {
        const bg = w.disabled ? C.button : w.primary ? (hover ? C.primaryHover : C.primary) : w.active ? C.active : hover ? C.buttonHover : C.button;
        ctx.fillStyle = bg;
        roundRect(ctx, w.rect, 18);
        ctx.fill();
        if (hover && !w.disabled) {
          ctx.strokeStyle = C.focus;
          ctx.lineWidth = 4;
          ctx.stroke();
        }
        const size = Math.min(36, Math.floor(w.rect.h * 0.42));
        text(ctx, w.label, { x: w.rect.x + 20, y: w.rect.y, w: w.rect.w - 40, h: w.rect.h }, size, {
          color: w.disabled ? C.disabled : C.text,
          align: "center",
          middle: true,
          bold: !!w.primary,
        });
        break;
      }
      case "chip": {
        ctx.fillStyle = w.active ? C.primary : hover ? C.buttonHover : C.button;
        roundRect(ctx, w.rect, w.rect.h / 2);
        ctx.fill();
        if (hover) {
          ctx.strokeStyle = C.focus;
          ctx.lineWidth = 4;
          ctx.stroke();
        }
        text(ctx, w.label, { x: w.rect.x + 18, y: w.rect.y, w: w.rect.w - 36, h: w.rect.h }, 28, { align: "center", middle: true });
        break;
      }
      case "tile": {
        const { rect, scene } = w;
        const captionH = 58;
        const img = { x: rect.x, y: rect.y, w: rect.w, h: rect.h - captionH };
        imageBox(ctx, images, scene.screenshot, img, 16);
        const dur = formatDuration(scene.durationSec);
        if (dur) {
          ctx.font = `600 24px ${FONT}`;
          const tw = ctx.measureText(dur).width + 20;
          ctx.fillStyle = "rgba(0,0,0,0.65)";
          roundRect(ctx, { x: img.x + img.w - tw - 10, y: img.y + img.h - 44, w: tw, h: 34 }, 8);
          ctx.fill();
          text(ctx, dur, { x: img.x + img.w - tw - 10, y: img.y + img.h - 44, w: tw, h: 34 }, 24, { align: "center", middle: true });
        }
        if (scene.resumeSec > 0 && scene.durationSec) {
          const f = Math.min(1, scene.resumeSec / scene.durationSec);
          ctx.fillStyle = "rgba(0,0,0,0.5)";
          ctx.fillRect(img.x, img.y + img.h - 8, img.w, 8);
          ctx.fillStyle = C.accent;
          ctx.fillRect(img.x, img.y + img.h - 8, img.w * f, 8);
        }
        const rating = stars(scene.rating100);
        text(ctx, scene.title, { x: rect.x + 4, y: rect.y + rect.h - captionH + 6, w: rect.w - (rating ? 130 : 8), h: 40 }, 28);
        if (rating) text(ctx, rating, { x: rect.x + rect.w - 126, y: rect.y + rect.h - captionH + 6, w: 122, h: 40 }, 22, { color: C.accent, align: "right" });
        if (hover) {
          ctx.strokeStyle = C.focus;
          ctx.lineWidth = 6;
          roundRect(ctx, img, 16);
          ctx.stroke();
        }
        break;
      }
      case "text":
        text(ctx, w.text, w.rect, w.size, { color: toneColor(w.tone), bold: w.bold, align: w.align, maxLines: w.maxLines, middle: (w.maxLines ?? 1) === 1 });
        break;
      case "image":
        imageBox(ctx, images, w.url, w.rect, 20);
        break;
      case "field": {
        ctx.fillStyle = C.tileBg;
        roundRect(ctx, w.rect, 18);
        ctx.fill();
        ctx.strokeStyle = C.accent;
        ctx.lineWidth = 4;
        ctx.stroke();
        const inner = { x: w.rect.x + 28, y: w.rect.y, w: w.rect.w - 56, h: w.rect.h };
        if (w.text) text(ctx, w.text + "▏", inner, 44, { middle: true });
        else text(ctx, w.placeholder, inner, 40, { color: C.muted, middle: true });
        break;
      }
      case "box":
        ctx.fillStyle = C.button;
        roundRect(ctx, w.rect, 18);
        ctx.fill();
        break;
    }
  }
}
