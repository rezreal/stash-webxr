// The plugin's settings (plugin/webxr.yml), parsed defensively: stash hands
// over whatever was saved, possibly nothing, possibly the wrong type.
// (player, fullscreen and spiralVr belonged to the hand-off to stash's own
// player, gone in 0.10; values still saved for them are ignored.)

/** theme: stash's theme as the page shows it; clinical: the plugin's own pale look */
export type ColorMode = "theme" | "clinical";

export interface WebXRSettings {
  /** show the in-session video readout always (it also shows on its own while the picture is missing) */
  videoDebug: boolean;
  /** where VR / AR take their colors from */
  colors: ColorMode;
}

export const DEFAULT_SETTINGS: WebXRSettings = { videoDebug: false, colors: "theme" };

export function parseSettings(raw: Record<string, unknown> | undefined | null): WebXRSettings {
  const r = raw ?? {};
  const videoDebug = r.videoDebug === true || r.videoDebug === "true";
  const co = typeof r.colors === "string" ? r.colors.trim().toLowerCase() : "";
  const colors: ColorMode = co === "clinical" ? "clinical" : "theme";
  return { videoDebug, colors };
}
