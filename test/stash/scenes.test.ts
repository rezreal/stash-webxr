import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_QUERY, formatDuration, sceneVariables, stars, stashSceneSource, toDetail } from "../../src/stash/scenes.ts";

describe("scene query -> GraphQL variables", () => {
  it("library: sort, direction, page, search", () => {
    const v = sceneVariables({ ...DEFAULT_QUERY, q: "  beach ", page: 3 }, 12);
    assert.deepEqual(v, { filter: { page: 3, per_page: 12, sort: "date", direction: "DESC", q: "beach" }, scene_filter: {} });
    assert.equal(sceneVariables({ ...DEFAULT_QUERY, sort: "title" }, 8).filter.direction, "ASC");
  });

  it("random sorts with a stable seed", () => {
    assert.equal(sceneVariables({ ...DEFAULT_QUERY, sort: "random", randomSeed: 4242.7 }, 12).filter.sort, "random_4242");
  });

  it("filters: tags, performers, minimum rating", () => {
    const v = sceneVariables({ ...DEFAULT_QUERY, tagIds: ["1", "2"], performerIds: ["7"], minRating: 60 }, 12);
    assert.deepEqual(v.scene_filter, {
      tags: { value: ["1", "2"], modifier: "INCLUDES_ALL", depth: 0 },
      performers: { value: ["7"], modifier: "INCLUDES_ALL" },
      rating100: { value: 59, modifier: "GREATER_THAN" },
    });
  });

  it("continue / recent shelves sort by last played, whatever sort was chosen", () => {
    const c = sceneVariables({ ...DEFAULT_QUERY, shelf: "continue", sort: "title" }, 12);
    assert.equal(c.filter.sort, "last_played_at");
    assert.equal(c.filter.direction, "DESC");
    assert.deepEqual(c.scene_filter.resume_time, { value: 0, modifier: "GREATER_THAN" });
    const r = sceneVariables({ ...DEFAULT_QUERY, shelf: "recent" }, 12);
    assert.deepEqual(r.scene_filter.play_count, { value: 0, modifier: "GREATER_THAN" });
  });
});

describe("scene mapping", () => {
  it("falls back to the file name, sorts markers, tolerates missing fields", () => {
    const d = toDetail({
      id: "5",
      title: " ",
      files: [{ basename: "clip.mp4", duration: 61.5, width: 3840, height: 1920 }],
      paths: { screenshot: "http://h/scene/5/screenshot", preview: "http://h/scene/5/preview" },
      scene_markers: [
        { id: "b", seconds: 90, title: "", primary_tag: { name: "Kiss" } },
        { id: "a", seconds: 10, title: "Start" },
      ],
    });
    assert.equal(d.title, "clip.mp4");
    assert.equal(d.preview, "http://h/scene/5/preview");
    assert.equal(toDetail({ id: "6" }).preview, null);
    assert.equal(d.durationSec, 61.5);
    assert.equal(d.height, 1920);
    assert.deepEqual(d.markers.map((m) => m.id), ["a", "b"]);
    assert.equal(d.markers[1]!.tag, "Kiss");
    assert.equal(d.resumeSec, 0);
    assert.equal(d.rating100, null);
    assert.deepEqual(d.tags, []);
  });

  it("source fetches through stash's GraphQL endpoint", async () => {
    const calls: { url: string; body: { query: string; variables: Record<string, unknown> } }[] = [];
    const fetchImpl = (async (url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      calls.push({ url, body });
      const data = body.query.includes("findScenes")
        ? { findScenes: { count: 1, scenes: [{ id: 1, title: "A", performers: [{ id: 3, name: "P" }] }] } }
        : body.query.includes("soundOnPreview")
          ? { configuration: { interface: { soundOnPreview: true } } }
          : { findTags: { tags: [{ id: 2, name: "T", scene_count: 9 }] } };
      return { ok: true, status: 200, json: async () => ({ data }) };
    }) as unknown as typeof fetch;
    const src = stashSceneSource({ fetchImpl, baseUrl: "https://stash.local/prefix/" });
    const page = await src.findScenes(DEFAULT_QUERY, 12);
    assert.equal(page.scenes[0]!.id, "1");
    assert.equal(page.scenes[0]!.performers[0]!.id, "3");
    assert.equal(await src.previewSound(), true);
    assert.deepEqual(await src.topTags(), [{ id: "2", name: "T", count: 9 }]);
    assert.equal(calls[0]!.url, "https://stash.local/prefix/graphql");
    assert.equal(calls[2]!.body.variables.filter && (calls[2]!.body.variables.filter as { sort: string }).sort, "scenes_count");
  });
});

describe("formatting", () => {
  it("durations", () => {
    assert.equal(formatDuration(754), "12:34");
    assert.equal(formatDuration(3754), "1:02:34");
    assert.equal(formatDuration(5), "0:05");
    assert.equal(formatDuration(null), "");
  });
  it("stars", () => {
    assert.equal(stars(60), "★★★☆☆");
    assert.equal(stars(100), "★★★★★");
    assert.equal(stars(0), "");
    assert.equal(stars(null), "");
  });
});
