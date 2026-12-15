import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PERFORMER_QUERY, performerVariables, toPerformer } from "../../src/stash/performers.ts";
import { stashSceneSource } from "../../src/stash/scenes.ts";

describe("performer query -> GraphQL variables", () => {
  it("most scenes first by default; name ascending; search; page", () => {
    assert.deepEqual(performerVariables({ ...DEFAULT_PERFORMER_QUERY, q: " ann ", page: 2 }, 72), {
      filter: { page: 2, per_page: 72, sort: "scenes_count", direction: "DESC", q: "ann" },
      performer_filter: {},
    });
    assert.equal(performerVariables({ ...DEFAULT_PERFORMER_QUERY, sort: "name" }, 72).filter.direction, "ASC");
  });

  it("favourites only, and a stable random order", () => {
    assert.deepEqual(performerVariables({ ...DEFAULT_PERFORMER_QUERY, favorites: true }, 72).performer_filter, { filter_favorites: true });
    assert.equal(performerVariables({ ...DEFAULT_PERFORMER_QUERY, sort: "random", randomSeed: 77.9 }, 72).filter.sort, "random_77");
  });

  it("reads stash's performers defensively", () => {
    assert.deepEqual(toPerformer({ id: 5, name: " Ann ", disambiguation: "", image_path: "/performer/5/image", scene_count: 12, rating100: 80, favorite: true }), {
      id: "5",
      name: "Ann",
      disambiguation: null,
      image: "/performer/5/image",
      sceneCount: 12,
      rating100: 80,
      favorite: true,
    });
    const bare = toPerformer({ id: "9" });
    assert.equal(bare.name, "Performer 9");
    assert.equal(bare.sceneCount, 0);
    assert.equal(bare.image, null);
    assert.equal(bare.favorite, false);
  });

  it("the source asks stash's findPerformers", async () => {
    let sent: { query: string; variables: Record<string, unknown> } | undefined;
    const fetchImpl = (async (_url: string, init: { body: string }) => {
      sent = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => ({ data: { findPerformers: { count: 40, performers: [{ id: 1, name: "A", scene_count: 3 }] } } }) };
    }) as unknown as typeof fetch;
    const page = await stashSceneSource({ fetchImpl }).findPerformers({ ...DEFAULT_PERFORMER_QUERY, favorites: true }, 72);
    assert.equal(page.count, 40);
    assert.equal(page.performers[0]!.sceneCount, 3);
    assert.match(sent!.query, /findPerformers\(filter: \$filter, performer_filter: \$performer_filter\)/);
    assert.match(sent!.query, /image_path/);
    assert.deepEqual(sent!.variables.performer_filter, { filter_favorites: true });
  });
});
