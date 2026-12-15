// What the VR browser reads from stash's GraphQL API (stash v0.31): pages of
// scenes for the grid, one scene with markers for the detail view, and the
// most used tags and performers for the filter view. The query state ->
// GraphQL variables mapping is pure and tested; the fetches go through
// graphql.ts (plain fetch, same origin, stash's session cookie).
import { graphqlRequest, type GraphQLOptions } from "./graphql.ts";
import { findPerformers, type PerformerPage, type PerformerQuery } from "./performers.ts";
import { readSceneView, type SceneView } from "../play/sceneView.ts";

export type SortKey = "date" | "created_at" | "rating" | "last_played_at" | "play_count" | "title" | "random";

/** which list the shelves show (the console menu's first buttons) */
export type Shelf = "library" | "continue" | "recent";

export interface SceneQuery {
  shelf: Shelf;
  q: string;
  sort: SortKey;
  tagIds: string[];
  performerIds: string[];
  /** 0 = any; else rating100 at least this (20 = 1 star ... 100 = 5 stars) */
  minRating: number;
  /** 1-based */
  page: number;
  /** seed for sort=random, so paging through a random order is stable */
  randomSeed: number;
}

export const DEFAULT_QUERY: SceneQuery = {
  shelf: "library",
  q: "",
  sort: "date",
  tagIds: [],
  performerIds: [],
  minRating: 0,
  page: 1,
  randomSeed: 1,
};

export const SORT_LABELS: Record<SortKey, string> = {
  date: "Date",
  created_at: "Added",
  rating: "Rating",
  last_played_at: "Last played",
  play_count: "Most played",
  title: "Title",
  random: "Random",
};

export const SORT_ORDER: SortKey[] = ["date", "created_at", "rating", "play_count", "title", "random"];

export interface Named {
  id: string;
  name: string;
}

export interface NamedCount extends Named {
  count: number;
}

export interface SceneSummary {
  id: string;
  title: string;
  date: string | null;
  rating100: number | null;
  durationSec: number | null;
  screenshot: string | null;
  /** stash's generated preview clip (mp4); may 404 when previews were not generated */
  preview: string | null;
  resumeSec: number;
  playCount: number;
  performers: Named[];
}

export interface Marker {
  id: string;
  title: string;
  seconds: number;
  tag: string;
}

export interface SceneDetail extends SceneSummary {
  details: string;
  studio: string | null;
  tags: Named[];
  markers: Marker[];
  width: number | null;
  height: number | null;
  /** the file's stream URL (stash's /scene/<id>/stream), for the in-VR player */
  stream: string | null;
  /** file basename and path: VR files are usually named for their projection */
  fileNames: string[];
  /** how it was last shown in VR (its webxr_view custom field), null: never changed */
  view: SceneView | null;
}

/** one of stash's sceneStreams: the direct stream and its transcodes */
export interface SceneStream {
  url: string;
  mime: string;
  label: string;
}

/** stash's FindFilterType + SceneFilterType for a query */
export function sceneVariables(query: SceneQuery, perPage: number): { filter: Record<string, unknown>; scene_filter: Record<string, unknown> } {
  let sort: string = query.sort;
  let direction = query.sort === "title" ? "ASC" : "DESC";
  const sceneFilter: Record<string, unknown> = {};
  if (query.shelf === "continue") {
    sort = "last_played_at";
    direction = "DESC";
    sceneFilter.resume_time = { value: 0, modifier: "GREATER_THAN" };
  } else if (query.shelf === "recent") {
    sort = "last_played_at";
    direction = "DESC";
    sceneFilter.play_count = { value: 0, modifier: "GREATER_THAN" };
  } else if (query.sort === "random") {
    sort = `random_${Math.max(1, Math.floor(query.randomSeed))}`;
  }
  if (query.tagIds.length) sceneFilter.tags = { value: [...query.tagIds], modifier: "INCLUDES_ALL", depth: 0 };
  if (query.performerIds.length) sceneFilter.performers = { value: [...query.performerIds], modifier: "INCLUDES_ALL" };
  if (query.minRating > 0) sceneFilter.rating100 = { value: query.minRating - 1, modifier: "GREATER_THAN" };
  const filter: Record<string, unknown> = { page: Math.max(1, query.page), per_page: perPage, sort, direction };
  const q = query.q.trim();
  if (q) filter.q = q;
  return { filter, scene_filter: sceneFilter };
}

const SUMMARY_FIELDS = `
  id title date rating100 resume_time play_count
  files { basename duration width height }
  paths { screenshot preview }
  performers { id name }
`;

export const FIND_SCENES = `query StashWebXRScenes($filter: FindFilterType, $scene_filter: SceneFilterType) {
  findScenes(filter: $filter, scene_filter: $scene_filter) {
    count
    scenes { ${SUMMARY_FIELDS} }
  }
}`;

export const FIND_SCENE = `query StashWebXRScene($id: ID!) {
  findScene(id: $id) {
    ${SUMMARY_FIELDS}
    details
    studio { name }
    tags { id name }
    scene_markers { id title seconds primary_tag { name } }
    files { path }
    paths { stream }
    custom_fields
  }
}`;

/** one scene custom field: partial sets it, remove deletes it; the others stay */
export const SCENE_FIELD = `mutation StashWebXRSceneField($input: SceneUpdateInput!) {
  sceneUpdate(input: $input) { id }
}`;

export const SCENE_STREAMS = `query StashWebXRStreams($id: ID!) {
  sceneStreams(id: $id) { url mime_type label }
}`;

/** stash's own UI settings: trackActivity, minimumPlayPercent (Interface > Scene player) */
export const UI_CONFIG = `query StashWebXRUiConfig {
  configuration { ui }
}`;

export const SAVE_ACTIVITY = `mutation StashWebXRSaveActivity($id: ID!, $resume_time: Float, $playDuration: Float) {
  sceneSaveActivity(id: $id, resume_time: $resume_time, playDuration: $playDuration)
}`;

export const ADD_PLAY = `mutation StashWebXRAddPlay($id: ID!) {
  sceneAddPlay(id: $id) { count }
}`;

/** stash's "Enable sound" for scene previews (Settings > Interface > Scene wall) */
export const PREVIEW_SOUND = `query StashWebXRPreviewSound {
  configuration { interface { soundOnPreview } }
}`;

export const TOP_TAGS = `query StashWebXRTags($filter: FindFilterType) {
  findTags(filter: $filter) { tags { id name scene_count } }
}`;

export const TOP_PERFORMERS = `query StashWebXRPerformers($filter: FindFilterType) {
  findPerformers(filter: $filter) { performers { id name scene_count } }
}`;

interface RawScene {
  id: string;
  title?: string | null;
  date?: string | null;
  rating100?: number | null;
  resume_time?: number | null;
  play_count?: number | null;
  files?: { basename?: string; path?: string; duration?: number; width?: number; height?: number }[];
  paths?: { screenshot?: string | null; preview?: string | null; stream?: string | null };
  custom_fields?: Record<string, unknown> | null;
  performers?: Named[];
  details?: string | null;
  studio?: { name?: string } | null;
  tags?: Named[];
  scene_markers?: { id: string; title?: string; seconds?: number; primary_tag?: { name?: string } }[];
}

function finiteOrNull(n: unknown): number | null {
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

export function toSummary(s: RawScene): SceneSummary {
  const file = s.files?.[0];
  return {
    id: String(s.id),
    title: (s.title ?? "").trim() || file?.basename || `Scene ${s.id}`,
    date: s.date || null,
    rating100: finiteOrNull(s.rating100),
    durationSec: finiteOrNull(file?.duration),
    screenshot: s.paths?.screenshot || null,
    preview: s.paths?.preview || null,
    resumeSec: finiteOrNull(s.resume_time) ?? 0,
    playCount: finiteOrNull(s.play_count) ?? 0,
    performers: (s.performers ?? []).map((p) => ({ id: String(p.id), name: p.name })),
  };
}

export function toDetail(s: RawScene): SceneDetail {
  const file = s.files?.[0];
  return {
    ...toSummary(s),
    details: (s.details ?? "").trim(),
    studio: s.studio?.name || null,
    tags: (s.tags ?? []).map((t) => ({ id: String(t.id), name: t.name })),
    markers: (s.scene_markers ?? [])
      .map((m) => ({
        id: String(m.id),
        title: (m.title ?? "").trim(),
        seconds: finiteOrNull(m.seconds) ?? 0,
        tag: m.primary_tag?.name ?? "",
      }))
      .sort((a, b) => a.seconds - b.seconds),
    width: finiteOrNull(file?.width),
    height: finiteOrNull(file?.height),
    stream: s.paths?.stream || null,
    fileNames: [file?.basename, file?.path].filter((n): n is string => !!n),
    view: readSceneView(s.custom_fields),
  };
}

/** where the VR browser gets its data; the real one talks to stash, tests use fakes */
export interface SceneSource {
  findScenes(query: SceneQuery, perPage: number): Promise<{ count: number; scenes: SceneSummary[] }>;
  findScene(id: string): Promise<SceneDetail | null>;
  topTags(): Promise<NamedCount[]>;
  topPerformers(): Promise<NamedCount[]>;
  /** a page of performers for the Performers list */
  findPerformers(query: PerformerQuery, perPage: number): Promise<PerformerPage>;
  /** whether stash's UI plays preview sound; false when unknown */
  previewSound(): Promise<boolean>;
  /** the in-VR player's fallbacks when the direct stream does not play */
  sceneStreams(id: string): Promise<SceneStream[]>;
  /** stash's UI config (configuration.ui), for trackActivity / minimumPlayPercent */
  uiConfig(): Promise<unknown>;
  saveActivity(id: string, resumeSec: number, playDurationSec: number): Promise<void>;
  addPlay(id: string): Promise<void>;
  /** sets (JSON) or removes (null) the scene's webxr_view custom field */
  saveSceneField(id: string, field: string, value: string | null): Promise<void>;
}

const TOP_N = 24;

export function stashSceneSource(opts: GraphQLOptions = {}): SceneSource {
  const top = { page: 1, per_page: TOP_N, sort: "scenes_count", direction: "DESC" };
  return {
    async findScenes(query, perPage) {
      const data = await graphqlRequest<{ findScenes: { count: number; scenes: RawScene[] } }>(FIND_SCENES, sceneVariables(query, perPage), opts);
      return { count: data.findScenes.count, scenes: data.findScenes.scenes.map(toSummary) };
    },
    async findScene(id) {
      const data = await graphqlRequest<{ findScene: RawScene | null }>(FIND_SCENE, { id }, opts);
      return data.findScene ? toDetail(data.findScene) : null;
    },
    async topTags() {
      const data = await graphqlRequest<{ findTags: { tags: (Named & { scene_count?: number })[] } }>(TOP_TAGS, { filter: top }, opts);
      return data.findTags.tags.map((t) => ({ id: String(t.id), name: t.name, count: t.scene_count ?? 0 }));
    },
    async topPerformers() {
      const data = await graphqlRequest<{ findPerformers: { performers: (Named & { scene_count?: number })[] } }>(TOP_PERFORMERS, { filter: top }, opts);
      return data.findPerformers.performers.map((p) => ({ id: String(p.id), name: p.name, count: p.scene_count ?? 0 }));
    },
    findPerformers(query, perPage) {
      return findPerformers(query, perPage, opts);
    },
    async previewSound() {
      const data = await graphqlRequest<{ configuration?: { interface?: { soundOnPreview?: boolean | null } } }>(PREVIEW_SOUND, {}, opts);
      return data.configuration?.interface?.soundOnPreview === true;
    },
    async sceneStreams(id) {
      const data = await graphqlRequest<{ sceneStreams?: { url?: string; mime_type?: string | null; label?: string | null }[] }>(SCENE_STREAMS, { id }, opts);
      return (data.sceneStreams ?? []).filter((x) => !!x.url).map((x) => ({ url: x.url!, mime: x.mime_type ?? "", label: x.label ?? "" }));
    },
    async uiConfig() {
      const data = await graphqlRequest<{ configuration?: { ui?: unknown } }>(UI_CONFIG, {}, opts);
      return data.configuration?.ui ?? null;
    },
    async saveActivity(id, resumeSec, playDurationSec) {
      await graphqlRequest(SAVE_ACTIVITY, { id, resume_time: resumeSec, playDuration: playDurationSec }, opts);
    },
    async addPlay(id) {
      await graphqlRequest(ADD_PLAY, { id }, opts);
    },
    async saveSceneField(id, field, value) {
      const custom_fields = value === null ? { remove: [field] } : { partial: { [field]: value } };
      await graphqlRequest(SCENE_FIELD, { input: { id, custom_fields } }, opts);
    },
  };
}

/** 754 -> "12:34", 3754 -> "1:02:34" */
export function formatDuration(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec < 0) return "";
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(r).padStart(2, "0")}`;
}

/** rating100 -> "★★★☆☆" (stash's 5-star view), "" when unrated */
export function stars(rating100: number | null): string {
  if (rating100 === null || rating100 <= 0) return "";
  const n = Math.max(0, Math.min(5, Math.round(rating100 / 20)));
  return "★".repeat(n) + "☆".repeat(5 - n);
}
