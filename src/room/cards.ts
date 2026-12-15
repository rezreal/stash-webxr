// What a card on the shelves shows: a scene's cover or a performer's
// portrait, its title strip when pointed at, and its preview clip. Pure.
import { formatDuration, stars, type SceneSummary } from "../stash/scenes.ts";
import type { PerformerSummary } from "../stash/performers.ts";

export interface ShelfCard {
  kind: "scene" | "performer";
  id: string;
  /** the title strip's left part */
  title: string;
  /** the title strip's right part (duration and stars, or scene count) */
  meta: string;
  image: string | null;
  /** a scene's preview clip; performers have none */
  preview: string | null;
  /** where a crop of a tall image centres, 0 (top) .. 1 (bottom): portraits keep their faces */
  focusY: number;
}

export function sceneCard(s: SceneSummary): ShelfCard {
  return {
    kind: "scene",
    id: s.id,
    title: s.title,
    meta: [formatDuration(s.durationSec), stars(s.rating100)].filter(Boolean).join("  "),
    image: s.screenshot,
    preview: s.preview,
    focusY: 0.5,
  };
}

/** a 16:9 cut of a portrait at about head height */
export const PORTRAIT_FOCUS_Y = 0.26;

export function performerCard(p: PerformerSummary): ShelfCard {
  const scenes = `${p.sceneCount} scene${p.sceneCount === 1 ? "" : "s"}`;
  return {
    kind: "performer",
    id: p.id,
    title: (p.favorite ? "♥ " : "") + p.name + (p.disambiguation ? ` (${p.disambiguation})` : ""),
    meta: [scenes, stars(p.rating100)].filter(Boolean).join("  "),
    image: p.image,
    preview: null,
    focusY: PORTRAIT_FOCUS_Y,
  };
}

/** same picture and text: the shelf can keep the card as it is */
export function sameCard(a: ShelfCard | null | undefined, b: ShelfCard | null | undefined): boolean {
  if (!a || !b) return a === b || (!a && !b);
  return a.kind === b.kind && a.id === b.id && a.image === b.image && a.title === b.title && a.meta === b.meta;
}
