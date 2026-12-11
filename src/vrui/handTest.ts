// The hand test view: what each input source (controller or tracked hand)
// is doing, to check on a headset that hand tracking reaches the page and
// that a pinch arrives as select. Fed by xr/app.ts - a sample per input slot
// each frame, and every select / squeeze event - and laid out as console
// widgets. Pure, tested without WebXR.
import { CANVAS_H, type Rect, type Widget } from "./widgets.ts";

export type HandEventType = "connected" | "disconnected" | "selectstart" | "select" | "selectend" | "squeezestart" | "squeeze" | "squeezeend";

/** what one input slot shows this frame */
export interface HandSample {
  /** describeInputSource(), or null when the slot is empty */
  source: string | null;
  /** has an XRHand */
  hand: boolean;
  /** joints with a pose this frame, of how many */
  jointsTracked: number;
  jointsTotal: number;
  /** thumb tip to index tip, mm; null without both joints */
  pinchMm: number | null;
  /** gamepad buttons pressed, e.g. [0]; null without a gamepad */
  buttonsPressed: number[] | null;
  buttonCount: number;
  /** what the target ray points at */
  aim: string;
}

export interface HandEvent {
  /** ms since the log started */
  atMs: number;
  slot: number;
  side: string;
  type: HandEventType;
  /** what the ray hit when it happened */
  target: string;
}

export interface SlotView extends HandSample {
  side: string;
  selectHeld: boolean;
  squeezeHeld: boolean;
  selects: number;
  squeezes: number;
}

export interface HandTestView {
  slots: SlotView[];
  /** newest first */
  events: HandEvent[];
}

/** thumb and index tips closer than this read as a pinch (three.js uses 2 cm too) */
export const PINCH_MM = 20;

const EMPTY: HandSample = { source: null, hand: false, jointsTracked: 0, jointsTotal: 0, pinchMm: null, buttonsPressed: null, buttonCount: 0, aim: "—" };

interface Slot {
  sample: HandSample;
  side: string;
  selectHeld: boolean;
  squeezeHeld: boolean;
  selects: number;
  squeezes: number;
}

export class HandTestLog {
  private slots: Slot[];
  private events: HandEvent[] = [];
  private t0: number;
  private readonly maxEvents: number;

  constructor(slotCount = 2, maxEvents = 12, now = 0) {
    this.slots = Array.from({ length: slotCount }, () => fresh());
    this.maxEvents = maxEvents;
    this.t0 = now;
  }

  /** the slot's state this frame; returns true when something shown changed */
  sample(slot: number, s: HandSample): boolean {
    const cur = this.slots[slot];
    if (!cur) return false;
    const changed = !sameSample(cur.sample, s);
    cur.sample = s;
    return changed;
  }

  event(slot: number, side: string, type: HandEventType, target: string, now: number): void {
    const s = this.slots[slot];
    if (!s) return;
    s.side = side || s.side;
    if (type === "selectstart") s.selectHeld = true;
    if (type === "selectend") s.selectHeld = false;
    if (type === "select") s.selects++;
    if (type === "squeezestart") s.squeezeHeld = true;
    if (type === "squeezeend") s.squeezeHeld = false;
    if (type === "squeeze") s.squeezes++;
    if (type === "disconnected") {
      s.selectHeld = false;
      s.squeezeHeld = false;
    }
    this.events.unshift({ atMs: Math.max(0, now - this.t0), slot, side: s.side, type, target });
    if (this.events.length > this.maxEvents) this.events.length = this.maxEvents;
  }

  /** forget counts and events, keep what is connected */
  clear(now: number): void {
    for (const s of this.slots) Object.assign(s, { selectHeld: false, squeezeHeld: false, selects: 0, squeezes: 0 });
    this.events = [];
    this.t0 = now;
  }

  view(): HandTestView {
    return {
      slots: this.slots.map((s) => ({ ...s.sample, side: s.side, selectHeld: s.selectHeld, squeezeHeld: s.squeezeHeld, selects: s.selects, squeezes: s.squeezes })),
      events: [...this.events],
    };
  }
}

function fresh(): Slot {
  return { sample: EMPTY, side: "?", selectHeld: false, squeezeHeld: false, selects: 0, squeezes: 0 };
}

/** pinch distance shown to the millimetre would redraw every frame: 5 mm steps */
function pinchStep(mm: number | null): number | null {
  return mm === null ? null : Math.round(mm / 5);
}

function sameSample(a: HandSample, b: HandSample): boolean {
  return (
    a.source === b.source &&
    a.hand === b.hand &&
    a.jointsTracked === b.jointsTracked &&
    a.jointsTotal === b.jointsTotal &&
    pinchStep(a.pinchMm) === pinchStep(b.pinchMm) &&
    a.buttonCount === b.buttonCount &&
    String(a.buttonsPressed) === String(b.buttonsPressed) &&
    a.aim === b.aim
  );
}

export function pinchText(mm: number | null): string {
  if (mm === null) return "—";
  return `${Math.round(mm)} mm · ${mm < PINCH_MM ? "PINCHED" : "open"}`;
}

export function buttonsText(pressed: number[] | null, count: number): string {
  if (pressed === null) return "no gamepad";
  return `${count} button${count === 1 ? "" : "s"} · ${pressed.length ? `pressed ${pressed.join(", ")}` : "none pressed"}`;
}

export function eventLine(e: HandEvent): string {
  return `${(e.atMs / 1000).toFixed(2).padStart(7)} s   ${e.side} #${e.slot}   ${e.type}${e.target ? `   → ${e.target}` : ""}`;
}

const r = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

/** the view's content, right of the sidebar between x0 and x1 */
export function handTestLayout(v: HandTestView, x0: number, x1: number): Widget[] {
  const cw = x1 - x0;
  const out: Widget[] = [
    { kind: "text", rect: r(x0, 28, 800, 64), text: "Hand test", size: 46, bold: true },
    { kind: "button", rect: r(x1 - 540, 32, 260, 72), label: "Clear log", action: { type: "clearHandLog" } },
    { kind: "button", rect: r(x1 - 260, 32, 260, 72), label: "◀ Back", action: { type: "back" } },
    {
      kind: "text",
      rect: r(x0, 100, cw, 40),
      text: "Pinch thumb and index: select should count up. Make a fist: squeeze. Joints show as dots, the last click as a marker.",
      size: 26,
      tone: "muted",
    },
  ];
  const gap = 40;
  const colW = (cw - gap) / 2;
  const rowH = 42;
  v.slots.slice(0, 2).forEach((s, i) => {
    const x = x0 + i * (colW + gap);
    let y = 160;
    const head = s.source ? `${s.side} (#${i})` : `#${i}: not connected`;
    out.push({ kind: "text", rect: r(x, y, colW, 48), text: head, size: 34, bold: true, tone: s.source ? "text" : "muted" });
    y += 54;
    if (!s.source) return;
    const row = (label: string, value: string, tone?: "accent" | "error" | "muted") => {
      out.push({ kind: "text", rect: r(x, y, 230, rowH), text: label, size: 26, tone: "muted" });
      out.push({ kind: "text", rect: r(x + 240, y, colW - 240, rowH), text: value, size: 26, tone });
      y += rowH;
    };
    row("Source", s.source);
    row("Hand", s.hand ? `yes · ${s.jointsTracked} / ${s.jointsTotal} joints tracked` : "no (controller)", s.hand ? (s.jointsTracked ? "accent" : "error") : undefined);
    if (s.hand) row("Thumb–index", pinchText(s.pinchMm), s.pinchMm !== null && s.pinchMm < PINCH_MM ? "accent" : undefined);
    row("Select", `${s.selectHeld ? "HELD" : "up"} · ${s.selects}×`, s.selectHeld ? "accent" : undefined);
    row("Squeeze", `${s.squeezeHeld ? "HELD" : "up"} · ${s.squeezes}×`, s.squeezeHeld ? "accent" : undefined);
    row("Gamepad", buttonsText(s.buttonsPressed, s.buttonCount));
    row("Aiming at", s.aim);
    // a pinch the hand makes but the browser does not report
    if (s.hand && s.pinchMm !== null && s.pinchMm < PINCH_MM && !s.selectHeld) row("", "pinched, but no selectstart", "error");
  });
  const top = 560;
  out.push({ kind: "text", rect: r(x0, top, cw, 46), text: "Events (newest first)", size: 32, bold: true });
  const lineH = 40;
  const maxLines = Math.floor((CANVAS_H - 24 - (top + 54)) / lineH);
  if (!v.events.length) out.push({ kind: "text", rect: r(x0, top + 54, cw, lineH), text: "None yet.", size: 26, tone: "muted" });
  v.events.slice(0, maxLines).forEach((e, i) => {
    const tone = e.type === "select" || e.type === "squeeze" ? "accent" : e.type === "connected" || e.type === "disconnected" ? "muted" : "text";
    out.push({ kind: "text", rect: r(x0, top + 54 + i * lineH, cw, lineH), text: eventLine(e), size: 26, tone });
  });
  return out;
}
