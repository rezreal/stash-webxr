// Lays out each view of the VR panel as widgets (see widgets.ts). Pure.
import type { CapabilityRow } from "../xr/capabilities.ts";
import {
  SORT_LABELS,
  formatDuration,
  stars,
  type NamedCount,
  type SceneDetail,
  type SceneQuery,
  type SceneSummary,
  type Shelf,
} from "../stash/scenes.ts";
import { PERFORMER_SORT_LABELS, type PerformerPage, type PerformerQuery } from "../stash/performers.ts";
import { CANVAS_H, CANVAS_W, type Action, type Rect, type View, type Widget } from "./widgets.ts";
import { playerLayout, type PlayerView } from "./playerLayout.ts";
import { handTestLayout, type HandTestView } from "./handTest.ts";

export type Loadable<T> =
  | { status: "idle" }
  | { status: "loading"; value?: T }
  | { status: "ready"; value: T }
  | { status: "error"; error: string; value?: T };

export interface ListPage {
  count: number;
  scenes: SceneSummary[];
}

/** what the shelves show: scenes (one of the lists) or performers */
export type Browse = "scenes" | "performers";

export interface UiState {
  view: View;
  browse: Browse;
  /** the Performers list: search, sort, favourites, page */
  pq: PerformerQuery;
  performerList: Loadable<PerformerPage>;
  /** names of performers picked from a card or a scene, for the filter summary */
  performerNames: Record<string, string>;
  /** where Back from detail / filters / search / info / hands goes */
  previous: View;
  /** what the shelves show: list (library / continue / recent), search, sort, filters, page */
  query: SceneQuery;
  /** search text while typing; applied with the keyboard's Search key */
  draftQ: string;
  /** the page on the shelves */
  list: Loadable<ListPage>;
  detail: Loadable<SceneDetail>;
  tags: Loadable<NamedCount[]>;
  performers: Loadable<NamedCount[]>;
  /** the in-VR player, while view = "player" */
  player?: PlayerView;
}

export interface LayoutOptions {
  /** scenes per page (the shelves' capacity) */
  perPage: number;
  infoRows: CapabilityRow[];
  /** the hand test view's state, while it is shown */
  hands?: HandTestView;
  /** passthrough on / off; null or absent: the session cannot show it */
  passthrough?: boolean | null;
}

const PAD = 24;
const SIDE_W = 320;
export const X0 = PAD + SIDE_W + 28; // content left
export const X1 = CANVAS_W - PAD; // content right
const CW = X1 - X0;

const r = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

export function pageCount(count: number, perPage: number): number {
  return Math.max(1, Math.ceil(count / perPage));
}

export function filterCount(q: SceneQuery): number {
  return q.tagIds.length + q.performerIds.length + (q.minRating > 0 ? 1 : 0);
}

function sidebar(s: UiState, o: LayoutOptions): Widget[] {
  const out: Widget[] = [];
  const h = 76;
  let y = 32;
  const add = (label: string, action: Action, active = false) => {
    out.push({ kind: "button", rect: r(PAD, y, SIDE_W, h), label, action, active });
    y += h + 14;
  };
  const home = s.view === "home";
  const scenes = s.browse === "scenes";
  for (const shelf of ["library", "continue", "recent"] as const) add(SHELF_LABELS[shelf], { type: "shelf", shelf }, home && scenes && s.query.shelf === shelf);
  add("Performers", { type: "performers" }, home && !scenes);
  y += 20;
  const q = scenes ? s.query.q : s.pq.q;
  add(q ? `Search: ${q}` : "Search…", { type: "view", view: "search" }, s.view === "search");
  const n = filterCount(s.query);
  // filters narrow scenes; the Performers list has its own Favourites switch
  if (scenes) add(n ? `Filters (${n})` : "Filters…", { type: "view", view: "filters" }, s.view === "filters");
  else {
    out.push({ kind: "button", rect: r(PAD, y, SIDE_W, h), label: "Filters…", action: { type: "view", view: "filters" }, disabled: true });
    y += h + 14;
  }
  const pt = typeof o.passthrough === "boolean";
  const n2 = pt ? 5 : 4;
  y = CANVAS_H - 32 - n2 * h - (n2 - 1) * 14;
  if (pt) add("Passthrough", { type: "passthrough" }, o.passthrough === true);
  add("Re-centre", { type: "recenter" });
  add("XR info", { type: "view", view: "info" }, s.view === "info");
  add("Hand test", { type: "view", view: "hands" }, s.view === "hands");
  add("Exit VR", { type: "exit" });
  return out;
}

function summaryLine(q: SceneQuery, tagNames: Map<string, string>, perfNames: Map<string, string>, picked: Record<string, string> = {}): string {
  const parts: string[] = [];
  if (q.q.trim()) parts.push(`“${q.q.trim()}”`);
  for (const id of q.performerIds) parts.push(perfNames.get(id) ?? picked[id] ?? `performer ${id}`);
  for (const id of q.tagIds) parts.push(`#${tagNames.get(id) ?? id}`);
  if (q.minRating > 0) parts.push(`★${q.minRating / 20}+`);
  return parts.join(" · ");
}

function names(l: Loadable<NamedCount[]>): Map<string, string> {
  const v = "value" in l ? l.value : undefined;
  return new Map((v ?? []).map((t) => [t.id, t.name]));
}

export const SHELF_LABELS: Record<Shelf, string> = { library: "Library", continue: "Continue watching", recent: "Recently played" };

/** the sign over the shelves: which list, search, page */
export function shelfLabel(s: UiState, perPage: number): string {
  if (s.browse === "performers") return performerShelfLabel(s, perPage);
  const q = s.query.q.trim();
  const name = SHELF_LABELS[s.query.shelf].toUpperCase() + (q ? ` · “${q.length > 24 ? q.slice(0, 23) + "…" : q}”` : "");
  const v = "value" in s.list ? s.list.value : undefined;
  if (s.list.status === "error") return `${name} · COULD NOT LOAD`;
  if (!v) return name;
  if (v.count === 0) return `${name} · ${filterCount(s.query) || q ? "NO MATCHES" : "NOTHING YET"}`;
  const pages = pageCount(v.count, perPage);
  return pages > 1 ? `${name} · PAGE ${Math.min(s.query.page, pages)} / ${pages}` : name;
}

function performerShelfLabel(s: UiState, perPage: number): string {
  const q = s.pq.q.trim();
  const name = (s.pq.favorites ? "FAVOURITE PERFORMERS" : "PERFORMERS") + (q ? ` · “${q.length > 24 ? q.slice(0, 23) + "…" : q}”` : "");
  const l = s.performerList;
  const v = "value" in l ? l.value : undefined;
  if (l.status === "error") return `${name} · COULD NOT LOAD`;
  if (!v) return name;
  if (v.count === 0) return `${name} · ${q || s.pq.favorites ? "NO MATCHES" : "NOTHING YET"}`;
  const pages = pageCount(v.count, perPage);
  return pages > 1 ? `${name} · PAGE ${Math.min(s.pq.page, pages)} / ${pages}` : name;
}

/** the page buttons and the status between them */
function pager(out: Widget[], status: string, error: boolean, page: number, pages: number): void {
  out.push({ kind: "button", rect: r(X0, 230, 440, 130), label: "◀ Previous page", action: { type: "page", delta: -1 }, disabled: page <= 1 });
  out.push({ kind: "text", rect: r(X0 + 460, 230, CW - 920, 130), text: status, size: 44, tone: error ? "error" : "text", align: "center", bold: true });
  out.push({ kind: "button", rect: r(X1 - 440, 230, 440, 130), label: "Next page ▶", action: { type: "page", delta: 1 }, disabled: page >= pages });
}

function performersHome(s: UiState, o: LayoutOptions): Widget[] {
  const out: Widget[] = [];
  const l = s.performerList;
  const value = "value" in l ? l.value : undefined;
  const count = value?.count;
  const title = "Performers" + (count === undefined ? "" : ` · ${count.toLocaleString("en-US")}`);
  out.push({ kind: "text", rect: r(X0, 28, CW - 700, 64), text: title, size: 46, bold: true });
  const q = s.pq.q.trim();
  const summary = [q ? `“${q}”` : "", s.pq.favorites ? "Favourites only" : ""].filter(Boolean).join(" · ");
  out.push({ kind: "text", rect: r(X0, 94, CW - 700, 44), text: summary || "All performers", size: 30, tone: "muted" });
  out.push({ kind: "button", rect: r(X1 - 680, 32, 340, 72), label: "♥ Favourites", action: { type: "favorites" }, active: s.pq.favorites });
  out.push({ kind: "button", rect: r(X1 - 320, 32, 320, 72), label: `Sort: ${PERFORMER_SORT_LABELS[s.pq.sort]}`, action: { type: "sort" } });
  const pages = value ? pageCount(value.count, o.perPage) : 1;
  const page = Math.min(s.pq.page, pages);
  const status =
    l.status === "error"
      ? `Could not load performers: ${l.error}`
      : l.status === "loading" || !value
        ? "Loading…"
        : value.count === 0
          ? "No performers match."
          : `Page ${page} of ${pages}`;
  pager(out, status, l.status === "error", page, pages);
  if (l.status === "error") out.push({ kind: "button", rect: r(X0 + CW / 2 - 140, 380, 280, 80), label: "Retry", action: { type: "retry" } });
  const hints = [
    "Point at a performer to see their name and how many scenes they are in.",
    "Click (trigger or pinch) to see their scenes in the library.",
    "The thumbstick turns pages. Search finds performers by name.",
  ];
  hints.forEach((t, i) => out.push({ kind: "text", rect: r(X0, 560 + i * 64, CW, 56), text: t, size: 32 }));
  return out;
}

function home(s: UiState, o: LayoutOptions): Widget[] {
  if (s.browse === "performers") return performersHome(s, o);
  const out: Widget[] = [];
  const list = s.list;
  const value = "value" in list ? list.value : undefined;
  const count = value?.count;
  const title = SHELF_LABELS[s.query.shelf] + (count === undefined ? "" : ` · ${count.toLocaleString("en-US")} scene${count === 1 ? "" : "s"}`);
  out.push({ kind: "text", rect: r(X0, 28, CW - 340, 64), text: title, size: 46, bold: true });
  const summary = summaryLine(s.query, names(s.tags), names(s.performers), s.performerNames);
  out.push({ kind: "text", rect: r(X0, 94, CW - 340, 44), text: summary || "All scenes", size: 30, tone: "muted" });
  // Continue watching / Recently played are always newest-played first
  if (s.query.shelf === "library") out.push({ kind: "button", rect: r(X1 - 320, 32, 320, 72), label: `Sort: ${SORT_LABELS[s.query.sort]}`, action: { type: "sort" } });

  const pages = value ? pageCount(value.count, o.perPage) : 1;
  const page = Math.min(s.query.page, pages);
  const status =
    list.status === "error"
      ? `Could not load scenes: ${list.error}`
      : list.status === "loading" || !value
        ? "Loading…"
        : value.count === 0
          ? "No scenes match."
          : `Page ${page} of ${pages}`;
  pager(out, status, list.status === "error", page, pages);
  if (list.status === "error") out.push({ kind: "button", rect: r(X0 + CW / 2 - 140, 380, 280, 80), label: "Retry", action: { type: "retry" } });

  const hints = [
    "Point at a cover to play its preview; click (trigger or pinch) to pick it up.",
    "The thumbstick turns pages. Search and Filters narrow the list shown.",
    "Grip goes back. Re-centre turns the room to where you are looking.",
  ];
  hints.forEach((t, i) => out.push({ kind: "text", rect: r(X0, 560 + i * 64, CW, 56), text: t, size: 32 }));
  return out;
}

export const MAX_MARKERS = 9;

function detail(s: UiState): Widget[] {
  const out: Widget[] = [{ kind: "button", rect: r(X0, 32, 200, 72), label: "◀ Back", action: { type: "back" } }];
  const d = s.detail;
  const scene = "value" in d ? d.value : undefined;
  if (!scene) {
    const text = d.status === "error" ? `Could not load the scene: ${d.error}` : "Loading…";
    out.push({ kind: "text", rect: r(X0, 520, CW, 60), text, size: 36, tone: d.status === "error" ? "error" : "muted", align: "center" });
    return out;
  }
  out.push({ kind: "text", rect: r(X0 + 230, 30, CW - 230, 120), text: scene.title, size: 46, bold: true, maxLines: 2 });
  out.push({ kind: "image", rect: r(X0, 170, 880, 495), url: scene.screenshot });
  out.push({ kind: "button", rect: r(X0, 690, 420, 100), label: "▶ Play", action: { type: "play", sceneId: scene.id, startSec: 0 }, primary: true });
  if (scene.resumeSec > 0) {
    out.push({
      kind: "button",
      rect: r(X0 + 440, 690, 440, 100),
      label: `▶ Resume ${formatDuration(scene.resumeSec)}`,
      action: { type: "play", sceneId: scene.id, startSec: scene.resumeSec },
      primary: true,
    });
  }
  const rx = X0 + 920;
  const rw = X1 - rx;
  let y = 170;
  const line = (text: string, size: number, maxLines = 1, tone: "text" | "muted" = "text") => {
    if (!text) return;
    const h = Math.ceil(size * 1.3) * maxLines;
    out.push({ kind: "text", rect: r(rx, y, rw, h), text, size, tone, maxLines });
    y += h + 14;
  };
  const res = scene.height ? `${scene.height}p` : "";
  line([scene.date ?? "", formatDuration(scene.durationSec), res].filter(Boolean).join(" · "), 32, 1, "muted");
  line(stars(scene.rating100), 36);
  line(scene.studio ? `Studio: ${scene.studio}` : "", 30);
  // performers as buttons: each shows the library filtered to them
  if (scene.performers.length) {
    let x = rx;
    let rows = 0;
    const ch = 60;
    for (const p of scene.performers) {
      const w = Math.min(rw, Math.round(p.name.length * 15 + 60));
      if (x + w > rx + rw && x > rx) {
        if (rows === 1) break;
        rows++;
        x = rx;
        y += ch + 10;
      }
      out.push({ kind: "chip", rect: r(x, y, w, ch), label: p.name, action: { type: "showPerformer", performer: { id: p.id, name: p.name } }, active: false });
      x += w + 12;
    }
    y += ch + 18;
  }
  line(scene.tags.length ? scene.tags.map((t) => `#${t.name}`).join("  ") : "", 28, 3, "muted");
  line(scene.playCount ? `Played ${scene.playCount}×` : "", 28, 1, "muted");
  if (y < 640) line(scene.details, 28, Math.max(1, Math.floor((660 - y) / Math.ceil(28 * 1.3))), "muted");

  if (scene.markers.length) {
    const extra = scene.markers.length - MAX_MARKERS;
    out.push({
      kind: "text",
      rect: r(X0, 820, CW, 46),
      text: `Markers${extra > 0 ? ` (first ${MAX_MARKERS} of ${scene.markers.length})` : ""}`,
      size: 32,
      bold: true,
    });
    const cols = 3;
    const gap = 20;
    const w = (CW - (cols - 1) * gap) / cols;
    scene.markers.slice(0, MAX_MARKERS).forEach((m, i) => {
      const c = i % cols;
      const row = Math.floor(i / cols);
      const label = `${formatDuration(m.seconds)}  ${m.title || m.tag || "Marker"}`;
      out.push({
        kind: "button",
        rect: r(X0 + c * (w + gap), 880 + row * 78, w, 64),
        label,
        action: { type: "play", sceneId: scene.id, startSec: m.seconds },
      });
    });
  }
  return out;
}

export const RATING_STEPS = [0, 20, 40, 60, 80, 100];

function chipGrid(out: Widget[], items: NamedCount[], top: number, selected: string[], kind: "tag" | "performer"): void {
  const cols = 6;
  const gap = 16;
  const w = (CW - (cols - 1) * gap) / cols;
  items.slice(0, 24).forEach((item, i) => {
    const c = i % cols;
    const row = Math.floor(i / cols);
    out.push({
      kind: "chip",
      rect: r(X0 + c * (w + gap), top + row * 74, w, 60),
      label: item.name,
      active: selected.includes(item.id),
      action: kind === "tag" ? { type: "toggleTag", tag: item } : { type: "togglePerformer", performer: item },
    });
  });
}

function loadNote(out: Widget[], l: Loadable<NamedCount[]>, top: number, what: string): NamedCount[] {
  const v = "value" in l ? l.value : undefined;
  if (l.status === "error") out.push({ kind: "text", rect: r(X0, top, CW, 50), text: `Could not load ${what}: ${l.error}`, size: 30, tone: "error" });
  else if (!v) out.push({ kind: "text", rect: r(X0, top, CW, 50), text: "Loading…", size: 30, tone: "muted" });
  else if (v.length === 0) out.push({ kind: "text", rect: r(X0, top, CW, 50), text: `No ${what}.`, size: 30, tone: "muted" });
  return v ?? [];
}

function filters(s: UiState): Widget[] {
  const out: Widget[] = [
    { kind: "text", rect: r(X0, 28, 800, 64), text: "Filters", size: 46, bold: true },
    { kind: "button", rect: r(X1 - 520, 32, 240, 72), label: "Clear all", action: { type: "clearFilters" }, disabled: filterCount(s.query) === 0 },
    { kind: "button", rect: r(X1 - 260, 32, 260, 72), label: "Done", action: { type: "back" }, primary: true },
    { kind: "text", rect: r(X0, 140, 220, 60), text: "Rating", size: 34, bold: true },
  ];
  RATING_STEPS.forEach((v, i) => {
    out.push({
      kind: "chip",
      rect: r(X0 + 230 + i * 190, 140, 176, 60),
      label: v === 0 ? "Any" : `★${v / 20}+`,
      active: s.query.minRating === v,
      action: { type: "rating", value: v },
    });
  });
  out.push({ kind: "text", rect: r(X0, 236, CW, 50), text: "Performers", size: 34, bold: true });
  chipGrid(out, loadNote(out, s.performers, 296, "performers"), 296, s.query.performerIds, "performer");
  out.push({ kind: "text", rect: r(X0, 620, CW, 50), text: "Tags", size: 34, bold: true });
  chipGrid(out, loadNote(out, s.tags, 680, "tags"), 680, s.query.tagIds, "tag");
  out.push({
    kind: "text",
    rect: r(X0, 1060, CW, 60),
    text: "The most used performers and tags. Everything chosen must match.",
    size: 28,
    tone: "muted",
  });
  return out;
}

export const KEY_ROWS = ["1234567890", "qwertyuiop", "asdfghjkl'", "zxcvbnm-.,"];
export const KEY_SPACE = " ";
export const KEY_BACKSPACE = "backspace";
export const KEY_CLEAR = "clear";
export const KEY_ENTER = "enter";

function search(s: UiState): Widget[] {
  const out: Widget[] = [
    { kind: "text", rect: r(X0, 28, 800, 64), text: s.browse === "performers" ? "Search performers" : "Search", size: 46, bold: true },
    { kind: "button", rect: r(X1 - 260, 32, 260, 72), label: "◀ Back", action: { type: "back" } },
    { kind: "field", rect: r(X0, 130, CW, 100), text: s.draftQ, placeholder: s.browse === "performers" ? "Name or alias…" : "Title, file name, details…" },
  ];
  const gap = 14;
  const w = (CW - 9 * gap) / 10;
  const h = 108;
  KEY_ROWS.forEach((row, ri) => {
    [...row].forEach((ch, ci) => {
      out.push({ kind: "button", rect: r(X0 + ci * (w + gap), 270 + ri * (h + gap), w, h), label: ch.toUpperCase(), action: { type: "key", key: ch } });
    });
  });
  const y = 270 + 4 * (h + gap);
  const unit = w + gap;
  out.push({ kind: "button", rect: r(X0, y, 2 * unit - gap, h), label: "Clear", action: { type: "key", key: KEY_CLEAR } });
  out.push({ kind: "button", rect: r(X0 + 2 * unit, y, 4 * unit - gap, h), label: "Space", action: { type: "key", key: KEY_SPACE } });
  out.push({ kind: "button", rect: r(X0 + 6 * unit, y, 2 * unit - gap, h), label: "⌫", action: { type: "key", key: KEY_BACKSPACE } });
  out.push({ kind: "button", rect: r(X0 + 8 * unit, y, 2 * unit - gap, h), label: "Search", action: { type: "key", key: KEY_ENTER }, primary: true });
  return out;
}

function info(o: LayoutOptions): Widget[] {
  const out: Widget[] = [
    { kind: "text", rect: r(X0, 28, 800, 64), text: "XR info", size: 46, bold: true },
    { kind: "button", rect: r(X1 - 260, 32, 260, 72), label: "◀ Back", action: { type: "back" } },
  ];
  const rowH = 44;
  o.infoRows.slice(0, 21).forEach((row, i) => {
    const y = 130 + i * rowH;
    out.push({ kind: "text", rect: r(X0, y, 620, rowH), text: row.label, size: 28, tone: "muted" });
    out.push({
      kind: "text",
      rect: r(X0 + 640, y, CW - 640, rowH),
      text: row.value,
      size: 28,
      tone: row.ok === false ? "error" : row.ok ? "accent" : "text",
    });
  });
  return out;
}

export function layout(s: UiState, o: LayoutOptions): Widget[] {
  if (s.view === "player" && s.player) return playerLayout(s.player);
  const content =
    s.view === "detail"
      ? detail(s)
      : s.view === "filters"
        ? filters(s)
        : s.view === "search"
          ? search(s)
          : s.view === "info"
            ? info(o)
            : s.view === "hands"
              ? handTestLayout(o.hands ?? { slots: [], events: [] }, X0, X1)
              : home(s, o);
  return [...sidebar(s, o), ...content];
}
