// Paints the widgets of a view onto the console canvas. Images come from an
// ImageCache that asks for a redraw when one arrives. Clinical palette to
// match the room: pale grey-white surfaces, dark text, one cyan accent.
import { CANVAS_H, CANVAS_W, type Rect, type Tone, type Widget } from "./widgets.ts";

const C = {
  panel: "#f2f5f7",
  panelEdge: "#9fd8e8",
  side: "#e5eaee",
  button: "#dce3e9",
  buttonHover: "#cbd7e0",
  active: "#c4e7f1",
  primary: "#0b9cc2",
  primaryHover: "#0fb3dc",
  onPrimary: "#ffffff",
  text: "#1b2630",
  muted: "#5c6c79",
  accent: "#0a87aa",
  error: "#b8352a",
  disabled: "#a3afb9",
  imageBg: "#d3dbe1",
  field: "#ffffff",
  focus: "#0ab4dc",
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
  ctx.fillStyle = C.imageBg;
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
  ctx.save();
  roundRect(ctx, { x: 0, y: 0, w: CANVAS_W, h: CANVAS_H }, 36);
  ctx.clip();
  ctx.fillStyle = C.side;
  ctx.fillRect(0, 0, 368, CANVAS_H);
  ctx.restore();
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
          color: w.disabled ? C.disabled : w.primary ? C.onPrimary : C.text,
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
        text(ctx, w.label, { x: w.rect.x + 18, y: w.rect.y, w: w.rect.w - 36, h: w.rect.h }, 28, {
          align: "center",
          middle: true,
          color: w.active ? C.onPrimary : C.text,
        });
        break;
      }
      case "text":
        text(ctx, w.text, w.rect, w.size, { color: toneColor(w.tone), bold: w.bold, align: w.align, maxLines: w.maxLines, middle: (w.maxLines ?? 1) === 1 });
        break;
      case "image":
        imageBox(ctx, images, w.url, w.rect, 20);
        break;
      case "field": {
        ctx.fillStyle = C.imageBg;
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
      case "slider": {
        // a track through the middle third, filled to value, ticks across it, a knob
        const th = Math.max(16, Math.round(w.rect.h / 3));
        const track = { x: w.rect.x, y: w.rect.y + (w.rect.h - th) / 2, w: w.rect.w, h: th };
        ctx.fillStyle = hover ? C.buttonHover : C.button;
        roundRect(ctx, track, th / 2);
        ctx.fill();
        const v = Math.min(1, Math.max(0, w.value));
        if (v > 0) {
          ctx.fillStyle = C.primary;
          roundRect(ctx, { ...track, w: Math.max(th, track.w * v) }, th / 2);
          ctx.fill();
        }
        ctx.fillStyle = C.text;
        for (const t of w.ticks ?? []) ctx.fillRect(Math.round(track.x + track.w * t) - 2, w.rect.y + 8, 4, w.rect.h - 16);
        const kx = track.x + track.w * v;
        const ky = w.rect.y + w.rect.h / 2;
        ctx.beginPath();
        ctx.arc(kx, ky, th * 0.9, 0, Math.PI * 2);
        ctx.fillStyle = C.field;
        ctx.fill();
        ctx.strokeStyle = hover ? C.focus : C.primary;
        ctx.lineWidth = 5;
        ctx.stroke();
        break;
      }
    }
  }
}
