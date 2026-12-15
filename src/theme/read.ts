// Reads stash's theme off the page: a few invisible elements with stash's own
// (Bootstrap) classes, and their computed colors. Computed styles, not CSS
// variables, so a theme plugin that restyles the classes directly is read
// as it looks. Each background is composited over the page background (a
// translucent card shows the page through it).
import { CLINICAL, derivePalette, mix, parseColor, type RGB, type ThemeSample, type XRPalette } from "./palette.ts";

/** what a probe element looks like: its background and text color, as getComputedStyle reports them */
export interface ProbeStyle {
  background: string;
  color: string;
}

/** probe name -> its computed style (null: could not be measured) */
export type Probe = (name: ProbeName) => ProbeStyle | null;

export type ProbeName = "body" | "card" | "secondary" | "primary" | "link" | "muted" | "danger";

function over(c: { rgb: RGB; alpha: number } | null, bg: RGB): RGB | undefined {
  if (!c || c.alpha < 0.02) return undefined;
  return c.alpha >= 1 ? c.rgb : mix(bg, c.rgb, c.alpha);
}

/** the sample a probe gives; null when the page has no readable background or text */
export function sampleTheme(probe: Probe): ThemeSample | null {
  const body = probe("body");
  const bgC = parseColor(body?.background);
  const textC = parseColor(body?.color);
  if (!bgC || bgC.alpha < 0.5 || !textC || textC.alpha < 0.5) return null;
  const bg = bgC.rgb;
  const text = textC.rgb;
  const bgOf = (n: ProbeName) => over(parseColor(probe(n)?.background), bg);
  const fgOf = (n: ProbeName) => over(parseColor(probe(n)?.color), bg);
  const primaryStyle = probe("primary");
  const sample: ThemeSample = { bg, text };
  const surface = bgOf("card");
  if (surface) sample.surface = surface;
  const secondary = bgOf("secondary");
  if (secondary) sample.secondary = secondary;
  const primary = over(parseColor(primaryStyle?.background), bg);
  if (primary) sample.primary = primary;
  const onPrimary = over(parseColor(primaryStyle?.color), primary ?? bg);
  if (onPrimary) sample.onPrimary = onPrimary;
  for (const [k, n] of [["link", "link"], ["muted", "muted"], ["danger", "danger"]] as const) {
    const c = fgOf(n);
    if (c) sample[k] = c;
  }
  return sample;
}

/** the palette for a session: from the theme (falling back to clinical when the page can't be read), or clinical */
export function paletteFor(colors: "theme" | "clinical", probe: Probe | null): XRPalette {
  if (colors !== "theme" || !probe) return CLINICAL;
  try {
    const s = sampleTheme(probe);
    return s ? derivePalette(s) : CLINICAL;
  } catch {
    return CLINICAL;
  }
}

const PROBES: Record<Exclude<ProbeName, "body">, string> = {
  card: `<div class="card"></div>`,
  secondary: `<button type="button" class="btn btn-secondary"></button>`,
  primary: `<button type="button" class="btn btn-primary"></button>`,
  link: `<a href="#"></a>`,
  muted: `<span class="text-muted"></span>`,
  danger: `<span class="text-danger"></span>`,
};

/**
 * Measures the page once: builds the probe elements off-screen, reads
 * their styles and removes them again. The returned probe answers from
 * that one reading.
 */
export function domProbe(doc: Document): Probe | null {
  const win = doc.defaultView;
  if (!win || !doc.body) return null;
  const styles = new Map<ProbeName, ProbeStyle>();
  const read = (el: Element): ProbeStyle => {
    const cs = win.getComputedStyle(el);
    return { background: cs.backgroundColor, color: cs.color };
  };
  // the page background: body, else the root element
  const body = read(doc.body);
  const bgAlpha = parseColor(body.background)?.alpha ?? 0;
  styles.set("body", bgAlpha >= 0.5 ? body : { background: read(doc.documentElement).background, color: body.color });
  const host = doc.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:absolute;left:-10000px;top:0;width:200px;visibility:hidden;pointer-events:none";
  for (const [name, html] of Object.entries(PROBES)) {
    const wrap = doc.createElement("div");
    wrap.innerHTML = html;
    wrap.dataset.probe = name;
    host.appendChild(wrap);
  }
  doc.body.appendChild(host);
  try {
    for (const wrap of Array.from(host.children)) {
      const el = wrap.firstElementChild;
      const name = (wrap as HTMLElement).dataset.probe as ProbeName;
      if (el) styles.set(name, read(el));
    }
  } finally {
    host.remove();
  }
  return (name) => styles.get(name) ?? null;
}
