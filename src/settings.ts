// The plugin's settings (plugin/webxr.yml), parsed defensively: stash hands
// over whatever was saved, possibly nothing, possibly the wrong type.

export type FullscreenMode = "video" | "player" | "none";
export type SpiralStereo = "sbs" | "sbs180" | "off";

export interface WebXRSettings {
  /** what Play makes fullscreen after leaving VR */
  fullscreen: FullscreenMode;
  /** Spiral Visualizer's VR video on Play, when the spiral shows for the scene */
  spiralVr: SpiralStereo;
}

export const DEFAULT_SETTINGS: WebXRSettings = { fullscreen: "video", spiralVr: "sbs180" };

export function parseSettings(raw: Record<string, unknown> | undefined | null): WebXRSettings {
  const r = raw ?? {};
  const fs = typeof r.fullscreen === "string" ? r.fullscreen.trim().toLowerCase() : "";
  const fullscreen: FullscreenMode = fs === "player" || fs === "none" ? fs : "video";
  const sv = typeof r.spiralVr === "string" ? r.spiralVr.trim().toLowerCase() : "";
  const spiralVr: SpiralStereo = sv === "sbs" || sv === "off" ? sv : "sbs180";
  return { fullscreen, spiralVr };
}
