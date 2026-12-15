import { strict as assert } from "node:assert";
import { test } from "node:test";
import { CLINICAL, contrast, derivePalette, ensureContrast, fromHex, hex, parseColor, type ThemeSample } from "../../src/theme/palette.ts";
import { paletteFor, sampleTheme, type ProbeName, type ProbeStyle } from "../../src/theme/read.ts";

// stash's default dark theme (ui/v2.5/src/styles/_theme.scss), as the browser computes it
const STASH_DARK: Record<ProbeName, ProbeStyle> = {
  body: { background: "rgb(32, 43, 51)", color: "rgb(245, 248, 250)" },
  card: { background: "rgb(48, 64, 77)", color: "rgb(245, 248, 250)" },
  secondary: { background: "rgb(57, 75, 89)", color: "rgb(255, 255, 255)" },
  primary: { background: "rgb(19, 124, 189)", color: "rgb(255, 255, 255)" },
  link: { background: "rgba(0, 0, 0, 0)", color: "rgb(72, 175, 240)" },
  muted: { background: "rgba(0, 0, 0, 0)", color: "rgb(191, 204, 214)" },
  danger: { background: "rgba(0, 0, 0, 0)", color: "rgb(219, 55, 55)" },
};

const probeOf = (styles: Partial<Record<ProbeName, ProbeStyle>>) => (n: ProbeName) => styles[n] ?? null;

const rgb = (h: string) => fromHex(h);

test("parseColor reads what getComputedStyle reports", () => {
  assert.deepEqual(parseColor("rgb(32, 43, 51)"), { rgb: [32, 43, 51], alpha: 1 });
  assert.deepEqual(parseColor("rgba(16, 22, 26, 0.3)"), { rgb: [16, 22, 26], alpha: 0.3 });
  assert.deepEqual(parseColor("rgb(16 22 26 / 50%)"), { rgb: [16, 22, 26], alpha: 0.5 });
  assert.deepEqual(parseColor("#abc"), { rgb: [170, 187, 204], alpha: 1 });
  assert.equal(parseColor("transparent")?.alpha, 0);
  assert.equal(parseColor("color(srgb 1 0 0)"), null);
  assert.equal(parseColor(""), null);
});

test("ensureContrast lightens on dark, darkens on light, and leaves readable colors alone", () => {
  const card = rgb("#30404d");
  const red = rgb("#db3737");
  assert.ok(contrast(red, card) < 3);
  const fixed = ensureContrast(red, card, 4.5);
  assert.ok(contrast(fixed, card) >= 4.5);
  assert.ok(fixed[0] > red[0] || fixed[1] > red[1], "lightened");
  const onWhite = ensureContrast(rgb("#9fd8e8"), rgb("#ffffff"), 4.5);
  assert.ok(contrast(onWhite, rgb("#ffffff")) >= 4.5);
  assert.deepEqual(ensureContrast(rgb("#f5f8fa"), card, 4.5), rgb("#f5f8fa"));
});

test("stash's dark theme gives a dark palette built from its colors", () => {
  const p = paletteFor("theme", probeOf(STASH_DARK));
  assert.equal(p.source, "theme");
  assert.equal(p.dark, true);
  assert.equal(p.ui.panel, "#30404d");
  assert.equal(p.ui.primary, "#137cbd");
  assert.equal(p.ui.text, "#f5f8fa");
  assert.equal(p.ui.button, "#394b59");
  // the hall is darker than the page
  assert.ok(contrast(rgb(p.room.wallBottom), rgb("#000000")) < contrast(rgb("#202b33"), rgb("#000000")));
});

test("every text color of a derived palette reads on what it sits on", () => {
  for (const sample of [
    sampleTheme(probeOf(STASH_DARK))!,
    // a light theme with a pale link and a pale primary
    { bg: rgb("#ffffff"), text: rgb("#222222"), surface: rgb("#f7f7f7"), primary: rgb("#7fd0ff"), link: rgb("#9fd8e8"), muted: rgb("#bbbbbb"), danger: rgb("#ff8080") },
    // only background and text
    { bg: rgb("#101010"), text: rgb("#777777") },
  ] satisfies ThemeSample[]) {
    const { ui, room } = derivePalette(sample);
    const on = (fg: string, bg: string) => contrast(rgb(fg), rgb(bg));
    assert.ok(on(ui.text, ui.panel) >= 7, `text ${ui.text} on ${ui.panel}`);
    assert.ok(on(ui.muted, ui.panel) >= 4.5, `muted ${ui.muted}`);
    assert.ok(on(ui.accent, ui.panel) >= 4.5, `accent ${ui.accent}`);
    assert.ok(on(ui.error, ui.panel) >= 4.5, `error ${ui.error}`);
    assert.ok(on(ui.onPrimary, ui.primary) >= 4.5, `onPrimary ${ui.onPrimary} on ${ui.primary}`);
    assert.ok(on(room.tagText, room.tagBg) >= 7);
    assert.ok(on(ui.button, ui.panel) >= 1.12, "buttons stand out from the panel");
    for (const v of [...Object.values(ui), ...Object.values(room)]) if (typeof v === "string") assert.match(v, /^#[0-9a-f]{6}$/);
  }
});

test("stash's danger red is lifted to read on its cards", () => {
  const p = paletteFor("theme", probeOf(STASH_DARK));
  assert.notEqual(p.ui.error, "#db3737");
  assert.ok(contrast(rgb(p.ui.error), rgb(p.ui.panel)) >= 4.5);
});

test("translucent backgrounds are composited over the page", () => {
  const s = sampleTheme(probeOf({ ...STASH_DARK, card: { background: "rgba(255, 255, 255, 0.5)", color: "" } }))!;
  assert.deepEqual(s.surface!.map(Math.round), [144, 149, 153]);
  // a transparent card is no card
  assert.equal(sampleTheme(probeOf({ ...STASH_DARK, card: { background: "rgba(0, 0, 0, 0)", color: "" } }))!.surface, undefined);
});

test("clinical, or an unreadable page, gives the clinical palette", () => {
  assert.equal(paletteFor("clinical", probeOf(STASH_DARK)), CLINICAL);
  assert.equal(paletteFor("theme", null), CLINICAL);
  assert.equal(paletteFor("theme", probeOf({ body: { background: "rgba(0, 0, 0, 0)", color: "rgb(0, 0, 0)" } })), CLINICAL);
  assert.equal(
    paletteFor("theme", () => {
      throw new Error("no DOM");
    }),
    CLINICAL,
  );
});

test("hex rounds and clamps", () => {
  assert.equal(hex([255.4, -3, 127.5]), "#ff0080");
});
