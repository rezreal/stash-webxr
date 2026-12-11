// Where Play goes: the in-VR player, or the hand-off to stash's own player
// (play/handoff.ts). The hand-off when the setting says so, and for
// audio-only scenes while Spiral Visualizer is installed: its visuals are
// drawn over stash's player, which the in-VR player does not show. Pure.
import type { WebXRSettings } from "../settings.ts";

export interface RouteScene {
  width: number | null;
  height: number | null;
}

/** no video stream: stash reports 0 x 0 (or nothing) for audio files */
export function isAudioOnly(s: RouteScene): boolean {
  return !s.width || !s.height;
}

export function playRoute(settings: Pick<WebXRSettings, "player" | "spiralVr">, scene: RouteScene, spiralInstalled: boolean): "vr" | "handoff" {
  if (settings.player === "handoff") return "handoff";
  if (spiralInstalled && settings.spiralVr !== "off" && isAudioOnly(scene)) return "handoff";
  return "vr";
}

/** window.stashSpiralViz with the startVr the hand-off uses (Spiral Visualizer 0.4+) */
export function spiralInstalled(win: unknown): boolean {
  const sp = (win as { stashSpiralViz?: { version?: unknown; startVr?: unknown } } | null)?.stashSpiralViz;
  return !!sp && typeof sp.version === "number" && sp.version >= 2 && typeof sp.startVr === "function";
}
