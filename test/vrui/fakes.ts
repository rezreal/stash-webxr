import type { NamedCount, SceneDetail, SceneQuery, SceneSource, SceneSummary } from "../../src/stash/scenes.ts";
import type { PerformerQuery, PerformerSummary } from "../../src/stash/performers.ts";

export function performer(id: number, p: Partial<PerformerSummary> = {}): PerformerSummary {
  return { id: String(id), name: `Performer ${id}`, disambiguation: null, image: `/performer/${id}/image`, sceneCount: id % 7, rating100: null, favorite: id % 3 === 0, ...p };
}

export function summary(id: number, p: Partial<SceneSummary> = {}): SceneSummary {
  return { id: String(id), title: `Scene ${id}`, date: null, rating100: null, durationSec: 600, screenshot: `/scene/${id}/screenshot`, preview: `/scene/${id}/preview`, resumeSec: 0, playCount: 0, performers: [], ...p };
}

export function detail(id: number, p: Partial<SceneDetail> = {}): SceneDetail {
  return { ...summary(id), details: "", studio: null, tags: [], markers: [], width: 1920, height: 1080, stream: `/scene/${id}/stream`, fileNames: [`scene${id}.mp4`], view: null, ...p };
}

/** a source with `total` scenes; records queries; calls can be held to test races */
export function fakeSource(total = 40) {
  const queries: SceneQuery[] = [];
  const performerQueries: PerformerQuery[] = [];
  const fieldWrites: { id: string; field: string; value: string | null }[] = [];
  let performerTotal = 30;
  const tags: NamedCount[] = [{ id: "t1", name: "Beach", count: 5 }, { id: "t2", name: "Night", count: 3 }];
  const performers: NamedCount[] = [{ id: "p1", name: "Ann", count: 4 }];
  let hold: Promise<void> | null = null;
  const source: SceneSource = {
    async findScenes(q, perPage) {
      queries.push(q);
      if (hold) await hold;
      const start = (q.page - 1) * perPage;
      const n = Math.max(0, Math.min(perPage, total - start));
      return { count: total, scenes: Array.from({ length: n }, (_, i) => summary(start + i + 1)) };
    },
    async findScene(id) {
      return id === "404" ? null : detail(Number(id));
    },
    async topTags() {
      return tags;
    },
    async topPerformers() {
      return performers;
    },
    async findPerformers(q, perPage) {
      performerQueries.push(q);
      if (hold) await hold;
      const start = (q.page - 1) * perPage;
      const n = Math.max(0, Math.min(perPage, performerTotal - start));
      return { count: performerTotal, performers: Array.from({ length: n }, (_, i) => performer(start + i + 1)) };
    },
    async previewSound() {
      return false;
    },
    async sceneStreams(id) {
      return [{ url: `/scene/${id}/stream`, mime: "video/mp4", label: "Direct stream" }];
    },
    async uiConfig() {
      return {};
    },
    async saveActivity() {},
    async addPlay() {},
    async saveSceneField(id, field, value) {
      fieldWrites.push({ id, field, value });
    },
  };
  return {
    source,
    queries,
    performerQueries,
    fieldWrites,
    setTotal: (n: number) => (total = n),
    setPerformerTotal: (n: number) => (performerTotal = n),
    holdNext() {
      let release!: () => void;
      hold = new Promise((r) => (release = r));
      return () => {
        hold = null;
        release();
      };
    },
  };
}

export const tick = () => new Promise((r) => setTimeout(r, 0));
