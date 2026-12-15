// Passthrough videos: what of the picture is cut out so the real room shows
// through, while passthrough is on. Two ways VR studios deliver it:
//
// - alpha packed (DeoVR / HereSphere / SLR, "_alpha" in the file name): an
//   ordinary opaque fisheye SBS video whose matte is painted, red on black,
//   into the frame's empty corners: each eye's matte is its fisheye picture
//   at 40 % (0.2 of the frame's width, 0.4 of its height), the left eye's
//   centred on the middle of the top edge, the right eye's on the frame's
//   corner, both wrapping around the frame's edges. Layout as two
//   independent open-source implementations (a packer and a player) agree.
// - chroma key: shot on a green or blue screen; the key color is removed
//   live, by its distance in CbCr (brightness does not matter), with a soft
//   edge and spill suppression (the screen's color tinting the edges).
//
// The cut-out applies wherever the scene plays: in passthrough the real room
// shows through, in the hall the hall does (the player draws a cut-out video
// over the hall's walls and floor, see xr/player.ts). The shader samples
// sRGB values like the tools that made the mattes. Pure (shader sources are
// strings).
import { isFisheye, type Projection } from "./projection.ts";

export type KeyMode = "none" | "alpha" | "chroma";

export const KEY_MODES: KeyMode[] = ["none", "alpha", "chroma"];

export const KEY_LABELS: Record<KeyMode, string> = { none: "Off", alpha: "Alpha mask", chroma: "Chroma key" };

export interface ChromaSettings {
  /** the screen's color, #rrggbb */
  color: string;
  /** how far (CbCr distance) from the key a color still counts as the screen: 0..0.6 */
  similarity: number;
  /** the soft edge beyond that: 0..0.3 */
  smoothness: number;
  /** how far out the screen's tint is removed: 0..0.5 */
  spill: number;
}

/** the screens VR studios use: DeoVR's recommended green, chroma green, chroma blue */
export const KEY_COLORS: { color: string; label: string }[] = [
  { color: "#2be640", label: "Green" },
  { color: "#00b140", label: "Deep green" },
  { color: "#0047bb", label: "Blue" },
];

export const DEFAULT_CHROMA: ChromaSettings = { color: KEY_COLORS[0]!.color, similarity: 0.22, smoothness: 0.08, spill: 0.12 };

/** each slider's range: the bar's 0..1 maps onto it */
export const CHROMA_RANGES: Record<"similarity" | "smoothness" | "spill", [number, number]> = {
  similarity: [0, 0.6],
  smoothness: [0, 0.3],
  spill: [0, 0.5],
};

export function chromaFromBar(field: keyof typeof CHROMA_RANGES, bar: number): number {
  const [a, b] = CHROMA_RANGES[field];
  return Math.round((a + Math.min(1, Math.max(0, bar)) * (b - a)) * 1000) / 1000;
}

export function chromaToBar(field: keyof typeof CHROMA_RANGES, v: number): number {
  const [a, b] = CHROMA_RANGES[field];
  return Math.min(1, Math.max(0, (v - a) / (b - a)));
}

export function nextKeyMode(m: KeyMode): KeyMode {
  return KEY_MODES[(KEY_MODES.indexOf(m) + 1) % KEY_MODES.length]!;
}

export function nextKeyColor(color: string): string {
  const i = KEY_COLORS.findIndex((k) => k.color === color.toLowerCase());
  return KEY_COLORS[(i + 1) % KEY_COLORS.length]!.color;
}

export function keyColorLabel(color: string): string {
  return KEY_COLORS.find((k) => k.color === color.toLowerCase())?.label ?? color;
}

/** "_alpha" in a fisheye file's name or tags: alpha packed */
export function guessKey(h: { names: string[]; tags: string[] }, p: Projection): KeyMode {
  if (!isFisheye(p)) return "none";
  const text = [...h.names, ...h.tags].map((s) => s.toLowerCase().replace(/[_.]+/g, " ")).join(" | ");
  return /\balpha\b/.test(text) ? "alpha" : "none";
}

/** what the shader does now: alpha masks exist only for fisheye */
export function activeKey(mode: KeyMode, p: Projection): KeyMode {
  return mode === "alpha" && !isFisheye(p) ? "none" : mode;
}

/** "#rrggbb" -> 0..1 sRGB */
export function hexRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1]!, 16) : 0x2be640;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const KEY_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** mode: 1 alpha packed (SBS fisheye), 2 chroma key */
export const KEY_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform int mode;
uniform vec3 keyColor;
uniform float similarity;
uniform float smoothness;
uniform float spill;
varying vec2 vUv;

vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
vec2 cbcr(vec3 c) {
  return vec2(-0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b, 0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b);
}

void main() {
  vec3 s = toSRGB(texture2D(map, vUv).rgb);
  float a = 1.0;
  if (mode == 1) {
    // which eye's half, and where in that eye's fisheye circle
    float eye = step(0.5, vUv.x);
    vec2 m = vec2((vUv.x - 0.5 * eye) * 2.0, vUv.y) - 0.5;
    if (length(m) > 0.5) discard;
    vec2 muv = fract(mix(vec2(0.5, 0.0), vec2(0.0, 0.0), eye) + m * vec2(0.2, 0.4));
    a = smoothstep(0.08, 0.92, toSRGB(texture2D(map, muv).rgb).r);
  } else if (mode == 2) {
    float base = distance(cbcr(s), cbcr(keyColor)) - similarity;
    a = pow(clamp(base / max(smoothness, 0.0001), 0.0, 1.0), 1.5);
    float keep = pow(clamp(base / max(spill, 0.0001), 0.0, 1.0), 1.5);
    float luma = dot(s, vec3(0.2126, 0.7152, 0.0722));
    s = mix(vec3(luma), s, keep);
  }
  if (a < 0.01) discard;
  gl_FragColor = vec4(toLinear(s), a);
  #include <colorspace_fragment>
}
`;
