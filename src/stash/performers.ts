// Performers for the shelves' Performers list: a page of stash's performers
// with their image, how many scenes they are in, rating and favourite. The
// query state -> GraphQL variables mapping is pure and tested; picking one
// shows the library filtered to them (vrui/controller.ts).
import { graphqlRequest, type GraphQLOptions } from "./graphql.ts";

export type PerformerSort = "scenes_count" | "name" | "rating" | "created_at" | "random";

export interface PerformerQuery {
  q: string;
  sort: PerformerSort;
  /** only stash's favourites */
  favorites: boolean;
  /** 1-based */
  page: number;
  /** seed for sort=random, so paging through a random order is stable */
  randomSeed: number;
}

export const DEFAULT_PERFORMER_QUERY: PerformerQuery = { q: "", sort: "scenes_count", favorites: false, page: 1, randomSeed: 1 };

export const PERFORMER_SORT_LABELS: Record<PerformerSort, string> = {
  scenes_count: "Most scenes",
  name: "Name",
  rating: "Rating",
  created_at: "Added",
  random: "Random",
};

export const PERFORMER_SORT_ORDER: PerformerSort[] = ["scenes_count", "name", "rating", "created_at", "random"];

export interface PerformerSummary {
  id: string;
  name: string;
  /** stash's disambiguation, shown after the name */
  disambiguation: string | null;
  /** stash's performer image (portrait; a generated placeholder when none was set) */
  image: string | null;
  sceneCount: number;
  rating100: number | null;
  favorite: boolean;
}

export interface PerformerPage {
  count: number;
  performers: PerformerSummary[];
}

/** stash's FindFilterType + PerformerFilterType for a query */
export function performerVariables(query: PerformerQuery, perPage: number): { filter: Record<string, unknown>; performer_filter: Record<string, unknown> } {
  const sort = query.sort === "random" ? `random_${Math.max(1, Math.floor(query.randomSeed))}` : query.sort;
  const filter: Record<string, unknown> = { page: Math.max(1, query.page), per_page: perPage, sort, direction: query.sort === "name" ? "ASC" : "DESC" };
  const q = query.q.trim();
  if (q) filter.q = q;
  const performer_filter: Record<string, unknown> = {};
  if (query.favorites) performer_filter.filter_favorites = true;
  return { filter, performer_filter };
}

export const FIND_PERFORMERS = `query StashWebXRPerformerPage($filter: FindFilterType, $performer_filter: PerformerFilterType) {
  findPerformers(filter: $filter, performer_filter: $performer_filter) {
    count
    performers { id name disambiguation image_path scene_count rating100 favorite }
  }
}`;

interface RawPerformer {
  id: string | number;
  name?: string | null;
  disambiguation?: string | null;
  image_path?: string | null;
  scene_count?: number | null;
  rating100?: number | null;
  favorite?: boolean | null;
}

export function toPerformer(p: RawPerformer): PerformerSummary {
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return {
    id: String(p.id),
    name: (p.name ?? "").trim() || `Performer ${p.id}`,
    disambiguation: (p.disambiguation ?? "").trim() || null,
    image: p.image_path || null,
    sceneCount: n(p.scene_count) ?? 0,
    rating100: n(p.rating100),
    favorite: p.favorite === true,
  };
}

export async function findPerformers(query: PerformerQuery, perPage: number, opts: GraphQLOptions = {}): Promise<PerformerPage> {
  const data = await graphqlRequest<{ findPerformers: { count: number; performers: RawPerformer[] } }>(FIND_PERFORMERS, performerVariables(query, perPage), opts);
  return { count: data.findPerformers.count, performers: data.findPerformers.performers.map(toPerformer) };
}
