// The VR library's state and behaviour, independent of three.js and canvas:
// actions in (a pointer's select on the console or on a cover, the
// thumbstick, squeeze), state and console widgets out, data from a
// SceneSource. The shelves show one page of one list, picked in the console
// menu: the library, Continue watching or Recently played, narrowed by
// search and filters; or the performers, by search and favourites, where
// picking one shows the library filtered to them. Tested with a fake source.
import { DEFAULT_QUERY, SORT_ORDER, type Named, type SceneDetail, type SceneQuery, type SceneSource } from "../stash/scenes.ts";
import { DEFAULT_PERFORMER_QUERY, PERFORMER_SORT_ORDER, type PerformerQuery } from "../stash/performers.ts";
import type { CapabilityRow } from "../xr/capabilities.ts";
import { KEY_BACKSPACE, KEY_CLEAR, KEY_ENTER, layout, pageCount, type UiState } from "./layout.ts";
import type { Loadable, ListPage } from "./layout.ts";
import type { PlayerView } from "./playerLayout.ts";
import type { HandTestView } from "./handTest.ts";
import type { Action, PlayerCmd, View, Widget } from "./widgets.ts";

export interface VrUiOptions {
  source: SceneSource;
  /** scenes per page: what the shelves hold */
  perPage: number;
  /**
   * Play / Resume / a marker with the scene's details at hand: true when the
   * in-VR player took it (it then calls showPlayer); false: it could not
   * (another plugin's video is showing), and the details stay
   */
  playInVr(scene: SceneDetail, startSec: number): boolean;
  /** a player control on the console; value: where a bar was hit (0..1) */
  onPlayer?(cmd: PlayerCmd, value?: number): void;
  /** ◀ Library / Back while playing: stop the player */
  onStopPlayer?(): void;
  onExit(): void;
  onRecenter(): void;
  /** the room's passthrough on / off; absent when the session cannot show it */
  onPassthrough?(): void;
  /** the room's passthrough now, null when the session cannot show it */
  passthrough?(): boolean | null;
  /** rows for the XR info view, read when it is shown */
  infoRows(): CapabilityRow[];
  /** the hand test view's state, read when it is shown */
  handTest?(): HandTestView;
  /** the hand test view's Clear log */
  onClearHandLog?(): void;
  /** something visible changed: redraw */
  onChange(): void;
  /** where the query was left last time (kept across sessions by the caller) */
  initialQuery?: SceneQuery;
  random?: () => number;
}

const MAX_QUERY = 60;

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export class VrUi {
  state: UiState;
  private readonly o: VrUiOptions;
  private widgetsCache: Widget[] | null = null;
  private listToken = 0;
  private performerToken = 0;
  private detailToken = 0;
  private disposed = false;

  constructor(o: VrUiOptions) {
    this.o = o;
    const query = { ...(o.initialQuery ?? DEFAULT_QUERY) };
    this.state = {
      view: "home",
      browse: "scenes",
      pq: { ...DEFAULT_PERFORMER_QUERY },
      performerList: { status: "idle" },
      performerNames: {},
      previous: "home",
      query,
      draftQ: query.q,
      list: { status: "idle" },
      detail: { status: "idle" },
      tags: { status: "idle" },
      performers: { status: "idle" },
    };
  }

  /** first load; call once */
  start(): void {
    void this.loadList();
    // names for the filter summary line, and the filter view is instant later
    void this.loadNamed("tags");
    void this.loadNamed("performers");
  }

  dispose(): void {
    this.disposed = true;
  }

  widgets(): Widget[] {
    if (!this.widgetsCache) {
      const infoRows = this.state.view === "info" ? this.o.infoRows() : [];
      const hands = this.state.view === "hands" ? this.o.handTest?.() : undefined;
      this.widgetsCache = layout(this.state, { perPage: this.o.perPage, infoRows, hands, passthrough: this.o.passthrough?.() ?? null });
    }
    return this.widgetsCache;
  }

  /** re-read infoRows etc. */
  refresh(): void {
    this.changed();
  }

  private set(patch: Partial<UiState>): void {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    this.changed();
  }

  private changed(): void {
    this.widgetsCache = null;
    this.o.onChange();
  }

  private go(view: View): void {
    if (view === this.state.view) return;
    const previous = this.state.view === "home" || this.state.view === "detail" ? this.state.view : this.state.previous;
    this.set({ view, previous });
  }

  private setQuery(patch: Partial<SceneQuery>, resetPage = true): void {
    const query = { ...this.state.query, ...patch };
    if (resetPage && patch.page === undefined) query.page = 1;
    this.set({ query });
    void this.loadList();
  }

  private setPerformerQuery(patch: Partial<PerformerQuery>, resetPage = true): void {
    const pq = { ...this.state.pq, ...patch };
    if (resetPage && patch.page === undefined) pq.page = 1;
    this.set({ pq });
    void this.loadPerformers();
  }

  async loadPerformers(): Promise<void> {
    const token = ++this.performerToken;
    const prev = "value" in this.state.performerList ? this.state.performerList.value : undefined;
    this.set({ performerList: { status: "loading", value: prev } });
    try {
      const value = await this.o.source.findPerformers(this.state.pq, this.o.perPage);
      if (token !== this.performerToken) return;
      const pages = pageCount(value.count, this.o.perPage);
      if (value.count > 0 && this.state.pq.page > pages) {
        this.set({ pq: { ...this.state.pq, page: pages } });
        return this.loadPerformers();
      }
      this.set({ performerList: { status: "ready", value } });
    } catch (err) {
      if (token !== this.performerToken) return;
      this.set({ performerList: { status: "error", error: errorText(err) } });
    }
  }

  /** the library, filtered to this performer alone (other filters and the search cleared) */
  private showPerformer(p: Named): void {
    this.openId = null;
    this.set({ view: "home", previous: "home", browse: "scenes", performerNames: { ...this.state.performerNames, [p.id]: p.name }, list: { status: "idle" } });
    this.setQuery({ shelf: "library", q: "", tagIds: [], performerIds: [p.id], minRating: 0 });
  }

  async loadList(): Promise<void> {
    const token = ++this.listToken;
    const prev = "value" in this.state.list ? this.state.list.value : undefined;
    this.set({ list: { status: "loading", value: prev } });
    try {
      const value = await this.o.source.findScenes(this.state.query, this.o.perPage);
      if (token !== this.listToken) return;
      // past the last page (filters narrowed, scenes deleted): go to the last one
      const pages = pageCount(value.count, this.o.perPage);
      if (value.count > 0 && this.state.query.page > pages) {
        this.set({ query: { ...this.state.query, page: pages } });
        return this.loadList();
      }
      this.set({ list: { status: "ready", value } });
    } catch (err) {
      if (token !== this.listToken) return;
      this.set({ list: { status: "error", error: errorText(err) } });
    }
  }

  /** the scene id currently open in the detail view (or playing), if any */
  openSceneId(): string | null {
    return this.state.view === "detail" || this.state.view === "player" ? this.openId : null;
  }

  /** the in-VR player started: the console shows its controls */
  showPlayer(p: PlayerView): void {
    this.openId = p.sceneId;
    this.set({ view: "player", previous: "detail", player: p });
  }

  /** the player's state changed; redraws only when something shown did */
  updatePlayer(patch: Partial<PlayerView>): void {
    const cur = this.state.player;
    if (!cur || this.state.view !== "player") return;
    const keys = Object.keys(patch) as (keyof PlayerView)[];
    if (keys.every((k) => cur[k] === patch[k])) return;
    this.set({ player: { ...cur, ...patch } });
  }

  /** leave the player for the scene's details, refreshed (resume time, play count) */
  stopPlayer(): void {
    if (this.state.view !== "player") return;
    this.o.onStopPlayer?.();
    this.set({ view: "detail", previous: "home", player: undefined });
    if (this.openId) void this.loadDetail(this.openId, true);
  }
  private openId: string | null = null;

  private async loadDetail(id: string, keep = false): Promise<void> {
    const token = ++this.detailToken;
    const prev = "value" in this.state.detail ? this.state.detail.value : undefined;
    this.set({ detail: keep && prev?.id === id ? { status: "loading", value: prev } : { status: "loading" } });
    try {
      const scene = await this.o.source.findScene(id);
      if (token !== this.detailToken) return;
      this.set({ detail: scene ? { status: "ready", value: scene } : { status: "error", error: "not found" } });
    } catch (err) {
      if (token !== this.detailToken) return;
      this.set({ detail: { status: "error", error: errorText(err) } });
    }
  }

  private async loadNamed(which: "tags" | "performers"): Promise<void> {
    const current = this.state[which];
    if (current.status === "loading" || current.status === "ready") return;
    this.set({ [which]: { status: "loading" } } as Partial<UiState>);
    try {
      const value = which === "tags" ? await this.o.source.topTags() : await this.o.source.topPerformers();
      this.set({ [which]: { status: "ready", value } } as Partial<UiState>);
    } catch (err) {
      this.set({ [which]: { status: "error", error: errorText(err) } } as Partial<UiState>);
    }
  }

  /** a pointer selected a widget's action; value: where along a slider (0..1) */
  act(a: Action, value?: number): void {
    switch (a.type) {
      case "view":
        if (a.view === "search") this.set({ draftQ: this.state.browse === "performers" ? this.state.pq.q : this.state.query.q });
        if (a.view === "filters") {
          void this.loadNamed("tags");
          void this.loadNamed("performers");
        }
        this.go(a.view);
        return;
      case "open":
        this.openId = a.sceneId;
        this.go("detail");
        void this.loadDetail(a.sceneId);
        return;
      case "play": {
        const start = Math.max(0, a.startSec);
        const d = "value" in this.state.detail ? this.state.detail.value : undefined;
        if (d && d.id === a.sceneId) this.o.playInVr(d, start);
        return;
      }
      case "player":
        if (this.state.view === "player") this.o.onPlayer?.(a.cmd, value);
        return;
      case "stopPlayer":
        this.stopPlayer();
        return;
      case "page":
        this.page(a.delta);
        return;
      case "performers":
        this.set({ view: "home", previous: "home", browse: "performers" });
        if (this.state.performerList.status === "idle") void this.loadPerformers();
        return;
      case "showPerformer":
        this.showPerformer(a.performer);
        return;
      case "favorites":
        this.setPerformerQuery({ favorites: !this.state.pq.favorites });
        return;
      case "shelf":
        this.set({ view: "home", previous: "home", browse: "scenes" });
        if (a.shelf !== this.state.query.shelf) {
          // another list starts on its page 1; the console says Loading… until it arrives
          this.set({ list: { status: "idle" } });
          this.setQuery({ shelf: a.shelf });
        }
        return;
      case "sort": {
        if (this.state.browse === "performers") {
          const i = PERFORMER_SORT_ORDER.indexOf(this.state.pq.sort);
          const sort = PERFORMER_SORT_ORDER[(i + 1) % PERFORMER_SORT_ORDER.length]!;
          const patch: Partial<PerformerQuery> = { sort };
          if (sort === "random") patch.randomSeed = Math.floor((this.o.random ?? Math.random)() * 1e8) + 1;
          this.setPerformerQuery(patch);
          return;
        }
        const i = SORT_ORDER.indexOf(this.state.query.sort);
        const sort = SORT_ORDER[(i + 1) % SORT_ORDER.length]!;
        const patch: Partial<SceneQuery> = { sort };
        if (sort === "random") patch.randomSeed = Math.floor((this.o.random ?? Math.random)() * 1e8) + 1;
        this.setQuery(patch);
        return;
      }
      case "toggleTag": {
        const ids = this.state.query.tagIds;
        this.setQuery({ tagIds: ids.includes(a.tag.id) ? ids.filter((x) => x !== a.tag.id) : [...ids, a.tag.id] });
        return;
      }
      case "togglePerformer": {
        const ids = this.state.query.performerIds;
        const id = a.performer.id;
        this.setQuery({ performerIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] });
        return;
      }
      case "rating":
        if (a.value !== this.state.query.minRating) this.setQuery({ minRating: a.value });
        return;
      case "clearFilters":
        this.setQuery({ tagIds: [], performerIds: [], minRating: 0 });
        return;
      case "key":
        this.key(a.key);
        return;
      case "back":
        this.back();
        return;
      case "retry":
        if (this.state.browse === "performers") void this.loadPerformers();
        else void this.loadList();
        return;
      case "recenter":
        this.o.onRecenter();
        return;
      case "passthrough":
        this.o.onPassthrough?.();
        this.changed();
        return;
      case "exit":
        this.o.onExit();
        return;
      case "clearHandLog":
        this.o.onClearHandLog?.();
        return;
    }
  }

  private key(k: string): void {
    const d = this.state.draftQ;
    if (k === KEY_BACKSPACE) this.set({ draftQ: d.slice(0, -1) });
    else if (k === KEY_CLEAR) this.set({ draftQ: "" });
    else if (k === KEY_ENTER) {
      const q = d.trim();
      this.set({ view: "home", previous: "home" });
      if (this.state.browse === "performers") this.setPerformerQuery({ q });
      else this.setQuery({ q });
    } else if (d.length < MAX_QUERY) this.set({ draftQ: d + k });
  }

  /** thumbstick / Previous / Next: the shelves' page, from any view */
  page(delta: number): void {
    if (this.state.browse === "performers") {
      const v = "value" in this.state.performerList ? this.state.performerList.value : undefined;
      const pages = v ? pageCount(v.count, this.o.perPage) : 1;
      const page = Math.min(pages, Math.max(1, this.state.pq.page + delta));
      if (page !== this.state.pq.page) this.setPerformerQuery({ page }, false);
      return;
    }
    const value = "value" in this.state.list ? this.state.list.value : undefined;
    const pages = value ? pageCount(value.count, this.o.perPage) : 1;
    const page = Math.min(pages, Math.max(1, this.state.query.page + delta));
    if (page !== this.state.query.page) this.setQuery({ page }, false);
  }

  /** Back button / squeeze */
  back(): void {
    const v = this.state.view;
    if (v === "home") return;
    if (v === "player") return this.stopPlayer();
    if (v === "detail") this.set({ view: "home", previous: "home" });
    else this.set({ view: this.state.previous === v ? "home" : this.state.previous, previous: "home" });
  }
}
