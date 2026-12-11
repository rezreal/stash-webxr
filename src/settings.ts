// The plugin's settings (plugin/webxr.yml), parsed defensively: stash hands
// over whatever was saved, possibly nothing, possibly the wrong type.

export type FullscreenMode = "video" | "player" | "none";
export type SpiralStereo = "sbs" | "sbs180" | "off";

export interface WebXRSettings {
  /** what Play makes fullscreen after leaving VR */
  fullscreen: FullscreenMode;
  /** metres from the viewer to the panel */
  panelDistance: number;
  /** scenes on one page of the grid: 8, 12 or 16 */
  perPage: 8 | 12 | 16;
  /** Spiral Visualizer's VR video on Play, when the spiral shows for the scene */
  spiralVr: SpiralStereo;
}

export const DEFAULT_SETTINGS: WebXRSettings = { fullscreen: "video", panelDistance: 2.2, perPage: 12, spiralVr: "sbs" };

function num(v: unknown): number | undefined {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

export function parseSettings(raw: Record<string, unknown> | undefined | null): WebXRSettings {
  const r = raw ?? {};
  const fs = typeof r.fullscreen === "string" ? r.fullscreen.trim().toLowerCase() : "";
  const fullscreen: FullscreenMode = fs === "player" || fs === "none" ? fs : "video";
  const d = num(r.panelDistance);
  const panelDistance = d === undefined ? DEFAULT_SETTINGS.panelDistance : Math.min(5, Math.max(1.2, d));
  const p = num(r.perPage);
  const perPage = p === undefined ? 12 : p <= 10 ? 8 : p >= 14 ? 16 : 12;
  const sv = typeof r.spiralVr === "string" ? r.spiralVr.trim().toLowerCase() : "";
  const spiralVr: SpiralStereo = sv === "sbs180" || sv === "off" ? sv : "sbs";
  return { fullscreen, panelDistance, perPage, spiralVr };
}
