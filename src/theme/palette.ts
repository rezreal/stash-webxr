// The colors of the immersive app: the console, the hall, the shelves, the
// rays. Either the clinical look the plugin always had (pale surfaces, dark
// text, one cyan accent) or one derived from stash's own theme, read off the
// page when the session starts (read.ts): its page background, card,
// secondary and primary buttons, links, text, muted and danger text.
//
// A theme only gives a handful of colors; everything else is mixed from
// them, and every text color is pushed until it reads on what it sits on:
// in a headset text is soft and small, so this matters more than on a
// monitor (stash's own danger red on its cards is 2.4:1, for instance).
//
// Pure: colors are [r, g, b] 0..255 in, "#rrggbb" out.

export type RGB = readonly [number, number, number];

/** what read.ts finds on the page (each already composited over the page background) */
export interface ThemeSample {
  /** the page background */
  bg: RGB;
  /** body text */
  text: RGB;
  /** a card's background */
  surface?: RGB;
  /** a secondary button */
  secondary?: RGB;
  /** a primary button, and its label */
  primary?: RGB;
  onPrimary?: RGB;
  /** a link */
  link?: RGB;
  muted?: RGB;
  danger?: RGB;
}

export interface UiColors {
  panel: string;
  panelEdge: string;
  side: string;
  button: string;
  buttonHover: string;
  active: string;
  primary: string;
  primaryHover: string;
  onPrimary: string;
  text: string;
  muted: string;
  accent: string;
  error: string;
  disabled: string;
  imageBg: string;
  /** the slider knob */
  knob: string;
  focus: string;
}

export interface RoomColors {
  /** what the hall's clear color is (seen nowhere but in gaps) */
  background: string;
  /** focus mode in VR: nothing but the video */
  void: string;
  wallTop: string;
  wallBottom: string;
  /** the grooves between the wall's panels */
  wallGroove: string;
  ceiling: string;
  floorCentre: string;
  floorEdge: string;
  /** light seams, the skirt line, the platform's edge, the floor's rings */
  accent: string;
  /** the ring light under the ceiling and the cove at its edge */
  glow: string;
  platform: string;
  /** shelf boards and the console's stand */
  board: string;
  /** a cover card's frame (hovered: accent) */
  frame: string;
  emptyCover: string;
  /** the shelf's label (LIBRARY) */
  label: string;
  /** the title strip over a hovered card */
  tagBg: string;
  tagText: string;
  tagMeta: string;
  ray: string;
  cursor: string;
  /** floating motes of light */
  dust: string;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunIntensity: number;
}

export interface XRPalette {
  /** where it came from */
  source: "clinical" | "theme";
  /** dark surfaces, light text */
  dark: boolean;
  ui: UiColors;
  room: RoomColors;
}

const CLINICAL_ACCENT = "#22c3e6";

export const CLINICAL: XRPalette = {
  source: "clinical",
  dark: false,
  ui: {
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
    knob: "#ffffff",
    focus: "#0ab4dc",
  },
  room: {
    background: "#e8edf0",
    void: "#050507",
    wallTop: "#f6f8fa",
    wallBottom: "#dfe6eb",
    wallGroove: "#cfd8df",
    ceiling: "#f7f9fa",
    floorCentre: "#f4f7f9",
    floorEdge: "#d5dde3",
    accent: CLINICAL_ACCENT,
    glow: "#e9fbff",
    platform: "#fbfcfd",
    board: "#f3f6f8",
    frame: "#ffffff",
    emptyCover: "#d9e0e5",
    label: "#3d4b56",
    tagBg: "#fafcfd",
    tagText: "#1b2630",
    tagMeta: "#0a87aa",
    ray: "#9fd3ff",
    cursor: "#ffffff",
    dust: CLINICAL_ACCENT,
    hemiSky: "#ffffff",
    hemiGround: "#c9d3da",
    hemiIntensity: 2.8,
    sunIntensity: 1.2,
  },
};

const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];

const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

export function hex(c: RGB): string {
  return "#" + c.map((v) => clamp255(v).toString(16).padStart(2, "0")).join("");
}

export function fromHex(h: string): RGB {
  const s = h.replace("#", "");
  const full = s.length === 3 ? s.split("").map((ch) => ch + ch).join("") : s;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

/** a CSS color as getComputedStyle reports it (rgb()/rgba(), either syntax) or #hex; null for anything else */
export function parseColor(s: string | null | undefined): { rgb: RGB; alpha: number } | null {
  if (!s) return null;
  const v = s.trim().toLowerCase();
  if (v === "transparent") return { rgb: [0, 0, 0], alpha: 0 };
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(v)) return { rgb: fromHex(v), alpha: 1 };
  const m = /^rgba?\(([^)]*)\)$/.exec(v);
  if (!m) return null;
  const parts = m[1]!.split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const num = (p: string, scale: number) => (p.endsWith("%") ? (parseFloat(p) / 100) * scale : parseFloat(p));
  const rgb = [num(parts[0]!, 255), num(parts[1]!, 255), num(parts[2]!, 255)];
  const alpha = parts[3] !== undefined ? num(parts[3], 1) : 1;
  if (rgb.some((x) => !Number.isFinite(x)) || !Number.isFinite(alpha)) return null;
  return { rgb: [clamp255(rgb[0]!), clamp255(rgb[1]!), clamp255(rgb[2]!)], alpha: Math.max(0, Math.min(1, alpha)) };
}

/** a over b, t = how much of b (0 = a, 1 = b) */
export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** WCAG relative luminance */
export function luminance(c: RGB): number {
  const lin = (v: number) => {
    const s = clamp255(v) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}

/** WCAG contrast ratio, 1..21 */
export function contrast(a: RGB, b: RGB): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** fg, lightened on a dark bg (darkened on a light one) just until it reaches `min` against bg */
export function ensureContrast(fg: RGB, bg: RGB, min: number): RGB {
  if (contrast(fg, bg) >= min) return fg;
  const target = luminance(bg) < 0.18 ? WHITE : BLACK;
  for (let t = 0.05; t < 1; t += 0.05) {
    const c = mix(fg, target, t);
    if (contrast(c, bg) >= min) return c;
  }
  return target;
}

/** at least a visible step from `base`: mixes toward `toward` if the two are too alike */
function distinct(c: RGB, base: RGB, toward: RGB, min = 1.12, t = 0.1): RGB {
  return contrast(c, base) >= min ? c : mix(base, toward, t);
}

export function derivePalette(s: ThemeSample): XRPalette {
  const bg = s.bg;
  const dark = luminance(bg) < 0.18;
  const text0 = s.text;
  const panel = s.surface ?? mix(bg, text0, 0.07);
  const linkish = s.link ?? s.primary ?? fromHex(dark ? "#48aff0" : "#0a87aa");
  const primary = s.primary ?? linkish;
  const accent = ensureContrast(linkish, panel, 4.5);
  const button = distinct(s.secondary ?? mix(panel, text0, 0.12), panel, text0);
  const text = ensureContrast(text0, panel, 7);
  const muted = ensureContrast(s.muted ?? mix(text0, panel, 0.35), panel, 4.5);
  const danger = s.danger ?? fromHex("#db3737");

  const ui: UiColors = {
    panel: hex(panel),
    panelEdge: hex(mix(panel, accent, 0.55)),
    side: hex(dark ? mix(panel, BLACK, 0.28) : mix(panel, text0, 0.05)),
    button: hex(button),
    buttonHover: hex(mix(button, text0, 0.14)),
    active: hex(mix(panel, primary, 0.4)),
    primary: hex(primary),
    primaryHover: hex(mix(primary, WHITE, 0.16)),
    onPrimary: hex(ensureContrast(s.onPrimary ?? WHITE, primary, 4.5)),
    text: hex(text),
    muted: hex(muted),
    accent: hex(accent),
    error: hex(ensureContrast(danger, panel, 4.5)),
    disabled: hex(mix(panel, text0, 0.38)),
    imageBg: hex(mix(panel, text0, 0.08)),
    knob: hex(dark ? text : WHITE),
    focus: hex(dark ? mix(accent, WHITE, 0.2) : accent),
  };

  // the hall: a step darker than the page in a dark theme (a cinema), a
  // step lighter in a light one; the accent only on lines and lights
  const wallMid = dark ? mix(bg, BLACK, 0.2) : mix(bg, WHITE, 0.35);
  const room: RoomColors = {
    background: hex(dark ? mix(bg, BLACK, 0.4) : mix(bg, WHITE, 0.3)),
    void: hex(dark ? mix(bg, BLACK, 0.85) : fromHex("#050507")),
    wallTop: hex(dark ? mix(mix(bg, accent, 0.06), BLACK, 0.05) : mix(bg, WHITE, 0.6)),
    wallBottom: hex(dark ? mix(bg, BLACK, 0.45) : mix(bg, text0, 0.05)),
    wallGroove: hex(mix(wallMid, BLACK, dark ? 0.35 : 0.1)),
    ceiling: hex(dark ? mix(bg, BLACK, 0.5) : mix(bg, WHITE, 0.7)),
    floorCentre: hex(dark ? mix(mix(bg, BLACK, 0.12), accent, 0.05) : mix(bg, WHITE, 0.6)),
    floorEdge: hex(dark ? mix(bg, BLACK, 0.62) : mix(bg, text0, 0.1)),
    accent: hex(dark ? mix(accent, WHITE, 0.1) : fromHex(CLINICAL_ACCENT)),
    glow: hex(mix(accent, WHITE, 0.7)),
    platform: hex(dark ? mix(panel, text0, 0.08) : mix(bg, WHITE, 0.8)),
    board: hex(dark ? mix(panel, text0, 0.07) : mix(bg, WHITE, 0.55)),
    frame: hex(dark ? mix(panel, text0, 0.3) : WHITE),
    emptyCover: hex(mix(panel, text0, 0.1)),
    label: hex(ensureContrast(s.muted ?? text0, wallMid, 4.5)),
    tagBg: hex(panel),
    tagText: hex(text),
    tagMeta: hex(accent),
    ray: hex(mix(accent, WHITE, 0.45)),
    cursor: hex(WHITE),
    dust: hex(mix(accent, WHITE, 0.5)),
    hemiSky: hex(dark ? mix(WHITE, accent, 0.12) : WHITE),
    hemiGround: hex(dark ? bg : mix(bg, text0, 0.15)),
    hemiIntensity: dark ? 2.4 : 2.8,
    sunIntensity: dark ? 1.0 : 1.2,
  };
  return { source: "theme", dark, ui, room };
}
