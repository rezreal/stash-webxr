// The plugin's settings (plugin/webxr.yml), parsed defensively: stash hands
// over whatever was saved, possibly nothing, possibly the wrong type.

export type FullscreenMode = "video" | "player" | "none";
export type SpiralStereo = "sbs" | "sbs180" | "off";
/** vr: play inside the running XR session; handoff: leave VR for stash's player */
export type PlayerMode = "vr" | "handoff";

export interface WebXRSettings {
  /** where Play plays */
  player: PlayerMode;
  /** with the hand-off: what Play makes fullscreen after leaving VR */
  fullscreen: FullscreenMode;
  /** Spiral Visualizer's VR video on Play, when the spiral shows for the scene */
  spiralVr: SpiralStereo;
}

export const DEFAULT_SETTINGS: WebXRSettings = { player: "vr", fullscreen: "video", spiralVr: "sbs180" };

export function parseSettings(raw: Record<string, unknown> | undefined | null): WebXRSettings {
  const r = raw ?? {};
  const fs = typeof r.fullscreen === "string" ? r.fullscreen.trim().toLowerCase() : "";
  const fullscreen: FullscreenMode = fs === "player" || fs === "none" ? fs : "video";
  const sv = typeof r.spiralVr === "string" ? r.spiralVr.trim().toLowerCase() : "";
  const spiralVr: SpiralStereo = sv === "sbs" || sv === "off" ? sv : "sbs180";
  const pl = typeof r.player === "string" ? r.player.trim().toLowerCase() : "";
  const player: PlayerMode = pl === "handoff" || pl === "hand-off" ? "handoff" : "vr";
  return { player, fullscreen, spiralVr };
}
