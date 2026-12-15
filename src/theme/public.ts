// The part of the session's palette other plugins get (window.stashXR.palette()):
// the console's colors, already checked for contrast, so a HUD can look like
// it belongs to the console.
import type { StashXRPalette } from "../contract.ts";
import type { XRPalette } from "./palette.ts";

export function publicPalette(p: XRPalette): StashXRPalette {
  const u = p.ui;
  return {
    source: p.source,
    dark: p.dark,
    surface: u.panel,
    surfaceAlt: u.button,
    edge: u.panelEdge,
    text: u.text,
    muted: u.muted,
    primary: u.primary,
    onPrimary: u.onPrimary,
    accent: u.accent,
    error: u.error,
  };
}
