import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { VrUi } from "../../src/vrui/controller.ts";
import { DEFAULT_QUERY } from "../../src/stash/scenes.ts";
import { KEY_ENTER } from "../../src/vrui/layout.ts";
import type { Action } from "../../src/vrui/widgets.ts";
import { fakeSource, tick } from "./fakes.ts";

function make(total = 40, extra: Partial<ConstructorParameters<typeof VrUi>[0]> = {}) {
  const f = fakeSource(total);
  const played: [string, number][] = [];
  let changes = 0;
  let exits = 0;
  let recenters = 0;
  const ui = new VrUi({
    source: f.source,
    perPage: 12,
    playInVr: (s, t) => (played.push([s.id, t]), true),
    onExit: () => exits++,
    onRecenter: () => recenters++,
    infoRows: () => [],
    onChange: () => changes++,
    random: () => 0.5,
    ...extra,
  });
  return { ui, f, played, counts: () => ({ changes, exits, recenters }) };
}

describe("VR library controller", () => {
  it("starts on the library; the menu switches the shelves to another list from its page 1", async () => {
    const { ui, f } = make(30);
    ui.start();
    await tick();
    assert.deepEqual(f.queries.map((q) => q.shelf), ["library"]);
    ui.page(1);
    await tick();
    ui.act({ type: "view", view: "filters" });
    ui.act({ type: "shelf", shelf: "continue" });
    assert.equal(ui.state.view, "home");
    assert.equal(ui.state.list.status, "loading");
    await tick();
    const last = f.queries.at(-1)!;
    assert.deepEqual([last.shelf, last.page], ["continue", 1]);
    assert.equal(ui.state.list.status, "ready");
    const n = f.queries.length;
    ui.act({ type: "shelf", shelf: "continue" });
    await tick();
    assert.equal(f.queries.length, n, "same list again: no reload");
  });

  it("remembers the list across sessions through initialQuery", async () => {
    const f = fakeSource(10);
    const ui = new VrUi({ source: f.source, perPage: 12, playInVr: () => true, onExit() {}, onRecenter() {}, infoRows: () => [], onChange() {}, initialQuery: { ...DEFAULT_QUERY, shelf: "recent" } });
    ui.start();
    await tick();
    assert.equal(f.queries[0]!.shelf, "recent");
  });

  it("loads the first page, pages with the stick and buttons within bounds", async () => {
    const { ui, f } = make(30);
    ui.start();
    await tick();
    assert.equal(ui.state.list.status, "ready");
    ui.page(-1);
    assert.equal(f.queries.length, 1, "no page 0");
    ui.page(1);
    ui.act({ type: "page", delta: 1 });
    await tick();
    assert.equal(ui.state.query.page, 3);
    ui.page(1);
    await tick();
    assert.equal(ui.state.query.page, 3, "no page 4 of 3");
  });

  it("opens a scene, plays from a marker, goes back", async () => {
    const { ui, played } = make();
    ui.start();
    await tick();
    ui.act({ type: "open", sceneId: "3" });
    assert.equal(ui.state.view, "detail");
    await tick();
    assert.equal(ui.state.detail.status, "ready");
    assert.equal(ui.openSceneId(), "3");
    ui.act({ type: "play", sceneId: "3", startSec: 42 });
    assert.deepEqual(played, [["3", 42]]);
    ui.back();
    assert.equal(ui.state.view, "home");
    assert.equal(ui.openSceneId(), null);
    ui.act({ type: "open", sceneId: "404" });
    await tick();
    assert.equal(ui.state.detail.status, "error");
  });

  it("search: typing, backspace, clear, enter applies to the library from page 1", async () => {
    const { ui, f } = make();
    ui.start();
    await tick();
    ui.page(1);
    ui.act({ type: "view", view: "search" });
    for (const k of ["s", "u", "x"]) ui.act({ type: "key", key: k });
    ui.act({ type: "key", key: "backspace" });
    ui.act({ type: "key", key: "n" });
    assert.equal(ui.state.draftQ, "sun");
    ui.act({ type: "key", key: "enter" });
    await tick();
    assert.equal(ui.state.view, "home");
    const last = f.queries.at(-1)!;
    assert.equal(last.q, "sun");
    assert.equal(last.shelf, "library");
    assert.equal(last.page, 1);
    ui.act({ type: "view", view: "search" });
    assert.equal(ui.state.draftQ, "sun", "the field starts with the current search");
    ui.act({ type: "key", key: "clear" });
    assert.equal(ui.state.draftQ, "");
    ui.back();
    assert.equal(ui.state.view, "home");
    assert.equal(ui.state.query.q, "sun", "back does not apply the draft");
  });

  it("filters toggle and reset to page 1; back returns to where filters were opened", async () => {
    const { ui, f } = make();
    ui.start();
    await tick();
    ui.page(1);
    ui.act({ type: "open", sceneId: "2" });
    ui.act({ type: "view", view: "filters" });
    const tag = { id: "t1", name: "Beach", count: 5 };
    ui.act({ type: "toggleTag", tag });
    ui.act({ type: "togglePerformer", performer: { id: "p1", name: "Ann", count: 4 } });
    ui.act({ type: "rating", value: 60 });
    await tick();
    assert.deepEqual(f.queries.at(-1)!.tagIds, ["t1"]);
    assert.equal(f.queries.at(-1)!.page, 1);
    ui.act({ type: "toggleTag", tag });
    assert.deepEqual(ui.state.query.tagIds, []);
    ui.act({ type: "clearFilters" });
    assert.deepEqual([ui.state.query.performerIds, ui.state.query.minRating], [[], 0]);
    ui.back();
    assert.equal(ui.state.view, "detail");
  });

  it("sort cycles; random gets a seed", () => {
    const { ui } = make();
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      ui.act({ type: "sort" });
      seen.push(ui.state.query.sort);
    }
    assert.deepEqual(seen, ["created_at", "rating", "play_count", "title", "random", "date"]);
    assert.equal(ui.state.query.randomSeed, 50_000_001, "seeded when random came round");
  });

  it("the thumbstick turns library pages from any view", async () => {
    const { ui } = make(40);
    ui.start();
    await tick();
    ui.act({ type: "open", sceneId: "1" });
    ui.page(1);
    await tick();
    assert.equal(ui.state.query.page, 2);
    assert.equal(ui.state.view, "detail");
  });

  it("a slow older page does not overwrite a newer one", async () => {
    const { ui, f } = make(100);
    ui.start();
    await tick();
    const release = f.holdNext();
    ui.page(1); // held
    release();
    ui.page(1);
    await tick();
    await tick();
    assert.equal(ui.state.query.page, 3);
    assert.equal(ui.state.list.status, "ready");
    const scenes = ui.state.list.status === "ready" ? ui.state.list.value.scenes : [];
    assert.equal(scenes[0]!.id, "25");
    assert.equal(f.queries.at(-1)!.page, 3);
  });

  it("jumps back to the last page when the result shrank under the current page", async () => {
    const { ui, f } = make(100);
    ui.start();
    await tick();
    for (let i = 0; i < 5; i++) ui.page(1);
    await tick();
    f.setTotal(20);
    await ui.loadList();
    assert.equal(ui.state.query.page, 2);
  });

  it("starts from the query of the last session", async () => {
    const { ui, f } = make(40, { initialQuery: { ...DEFAULT_QUERY, page: 2, q: "x" } });
    ui.start();
    await tick();
    assert.equal(f.queries[0]!.page, 2);
    assert.equal(ui.state.draftQ, "x");
  });

  it("re-centre and exit reach the app; widgets are cached until something changes", async () => {
    const { ui, counts } = make();
    ui.act({ type: "recenter" });
    ui.act({ type: "exit" });
    assert.deepEqual([counts().exits, counts().recenters], [1, 1]);
    const a = ui.widgets();
    assert.equal(ui.widgets(), a);
    ui.act({ type: "view", view: "info" });
    assert.notEqual(ui.widgets(), a);
  });

  it("the Performers list: loads on first open, pages, searches, sorts and filters favourites on its own", async () => {
    const { ui, f } = make(30);
    ui.start();
    await tick();
    ui.act({ type: "performers" });
    assert.equal(ui.state.browse, "performers");
    await tick();
    assert.equal(ui.state.performerList.status, "ready");
    assert.equal(f.performerQueries.length, 1);
    ui.page(1);
    await tick();
    assert.equal(f.performerQueries.at(-1)!.page, 2);
    assert.equal(ui.state.query.page, 1, "the scenes' page is untouched");
    ui.page(5);
    await tick();
    assert.equal(ui.state.pq.page, 3, "30 performers, 12 a page: 3 pages");
    ui.act({ type: "view", view: "search" });
    for (const k of "ann") ui.act({ type: "key", key: k });
    ui.act({ type: "key", key: KEY_ENTER });
    await tick();
    assert.equal(f.performerQueries.at(-1)!.q, "ann");
    assert.equal(f.performerQueries.at(-1)!.page, 1);
    assert.equal(ui.state.query.q, "", "the scenes' search is untouched");
    ui.act({ type: "sort" });
    await tick();
    assert.equal(f.performerQueries.at(-1)!.sort, "name");
    ui.act({ type: "favorites" });
    await tick();
    assert.equal(f.performerQueries.at(-1)!.favorites, true);
    // back to a scene list and again: no reload of the performers
    const n = f.performerQueries.length;
    ui.act({ type: "shelf", shelf: "library" });
    assert.equal(ui.state.browse, "scenes");
    ui.act({ type: "performers" });
    await tick();
    assert.equal(f.performerQueries.length, n);
  });

  it("picking a performer shows the library filtered to them alone, named in the summary", async () => {
    const { ui, f } = make(30);
    ui.start();
    await tick();
    ui.act({ type: "toggleTag", tag: { id: "t1", name: "Beach", count: 5 } });
    ui.act({ type: "performers" });
    await tick();
    ui.act({ type: "showPerformer", performer: { id: "77", name: "Zoe" } });
    assert.equal(ui.state.browse, "scenes");
    assert.equal(ui.state.view, "home");
    await tick();
    const q = f.queries.at(-1)!;
    assert.deepEqual([q.shelf, q.performerIds, q.tagIds, q.q, q.page], ["library", ["77"], [], "", 1]);
    const texts = ui.widgets().filter((w) => w.kind === "text").map((w) => (w as { text: string }).text);
    assert.ok(texts.includes("Zoe"), "the summary names them");
  });

  it("a performer in a scene's details is a button to their scenes", async () => {
    const { ui, f } = make(30);
    ui.start();
    await tick();
    ui.act({ type: "open", sceneId: "3" });
    await tick();
    // the fake scene has no performers; give it one through the source
    f.source.findScene = async (id) => ({ ...(await fakeSource().source.findScene(id))!, performers: [{ id: "p9", name: "Nina" }] });
    ui.act({ type: "open", sceneId: "3" });
    await tick();
    const chip = ui.widgets().find((w) => w.kind === "chip" && w.label === "Nina");
    assert.ok(chip && "action" in chip);
    ui.act(chip.action);
    await tick();
    assert.deepEqual(f.queries.at(-1)!.performerIds, ["p9"]);
  });

  it("the sidebar's Passthrough switch: only when the session can, and the console redraws", async () => {
    let on = false;
    let switched = 0;
    const { ui } = make(30, { passthrough: () => on, onPassthrough: () => (switched++, (on = !on)) });
    ui.start();
    await tick();
    const btn = () => ui.widgets().find((w) => w.kind === "button" && w.label === "Passthrough") as { action: Action; active?: boolean } | undefined;
    assert.equal(btn()!.active, false);
    ui.act(btn()!.action);
    assert.equal(switched, 1);
    assert.equal(btn()!.active, true, "redrawn with the new state");
    const none = make(30);
    none.ui.start();
    await tick();
    assert.equal(none.ui.widgets().some((w) => w.kind === "button" && w.label === "Passthrough"), false);
  });
});

