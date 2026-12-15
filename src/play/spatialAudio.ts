// Spatial sound: the video's stereo track stays with the scene instead of
// with your head. Its two channels are anchored in the room (the rig's
// frame: -z is the scene's front, +x its right):
//
// - 180° / fisheye / 360° spheres: at the scene's front, 30° left and right
//   of its centre. Only the direction counts (leaning in or zooming does not
//   make it louder), so the anchors are directions from the rig's origin.
// - a flat screen: at the screen's left and right edges, seen from where
//   your head really is; walking back makes it a little quieter.
//
// Each channel is panned to your ears by its direction from where you face
// (equal-power, scaled so that facing the front gives back the untouched
// stereo track), a little quieter from behind and a little duller: past
// your side a channel loses some treble, as the ear's own shape muffles
// what comes from behind (the cue that tells behind from ahead). No HRTF:
// much VR audio is binaural and already carries its own "ahead" cues;
// filtering it a second time colours it. Ahead and to the sides nothing is
// filtered. Pure; the Web Audio graph is SpatialSound below.

/** a channel ahead or to the side: no treble cut (above hearing) */
export const OPEN_HZ = 20000;
/** straight behind: a gentle cut from here (subtle; a muffled 2 kHz would sound like a wall) */
export const BEHIND_HZ = 7000;

/** a sphere's channels sit this far left / right of the scene's centre */
export const ANCHOR_DEG = 30;
const ANCHOR_SIN = Math.sin((ANCHOR_DEG * Math.PI) / 180);
/** from straight behind, a channel is this loud */
const BEHIND = 0.5;

/** where the head is and which way it faces, in the rig's frame (yaw: + = turned right) */
export interface HeadPose {
  x: number;
  z: number;
  yaw: number;
}

export interface Anchor {
  x: number;
  z: number;
}

/** how much of each channel goes to each ear: ll = left channel to left ear, rl = right channel to left ear… */
export interface ChannelGains {
  ll: number;
  lr: number;
  rl: number;
  rr: number;
}

/** the untouched stereo track */
export const ORIGINAL: ChannelGains = { ll: 1, lr: 0, rl: 0, rr: 1 };

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** a yaw (radians, + = right) from a direction in the rig's frame; NaN-free */
export function yawOf(dx: number, dz: number): number {
  return dx === 0 && dz === 0 ? 0 : Math.atan2(dx, -dz);
}

/** the anchor's direction relative to where the head faces: 0 ahead, + to the right, ±π behind */
export function azimuth(head: HeadPose, a: Anchor): number {
  return wrap(yawOf(a.x - head.x, a.z - head.z) - head.yaw);
}

/** one source at azimuth az: [left ear, right ear] */
export function earGains(az: number): [number, number] {
  const pan = Math.min(1, Math.max(-1, Math.sin(az) / ANCHOR_SIN));
  const a = ((pan + 1) * Math.PI) / 4;
  // full level ahead and to the sides, down to BEHIND from straight behind
  const level = Math.abs(az) <= Math.PI / 2 ? 1 : BEHIND + (1 - BEHIND) * (1 + Math.cos(az));
  return [Math.cos(a) * level, Math.sin(a) * level];
}

/** one source at azimuth az: its treble cut, OPEN_HZ ahead and to the sides down to BEHIND_HZ straight behind */
export function cutoffHz(az: number): number {
  const t = Math.max(0, (Math.abs(wrap(az)) - Math.PI / 2) / (Math.PI / 2));
  // eased, and even in steps of the ear's (logarithmic) pitch
  const e = t * t * (3 - 2 * t);
  return OPEN_HZ * Math.pow(BEHIND_HZ / OPEN_HZ, e);
}

/** a sphere's anchors: directions at the front, ±ANCHOR_DEG */
export function sphereAnchors(): [Anchor, Anchor] {
  return [
    { x: -ANCHOR_SIN, z: -Math.cos((ANCHOR_DEG * Math.PI) / 180) },
    { x: ANCHOR_SIN, z: -Math.cos((ANCHOR_DEG * Math.PI) / 180) },
  ];
}

export interface FlatScreen {
  /** the screen's centre, rig frame (z negative: ahead) */
  z: number;
  widthM: number;
  /** its usual distance: from there on it is not made quieter */
  refDist: number;
}

/**
 * The gains for this head pose. flat: the screen (anchors at its edges,
 * distance counts); otherwise a sphere (directions only).
 */
export function channelGains(head: HeadPose, flat: FlatScreen | null): ChannelGains {
  return channelMix(head, flat).gains;
}

/** each channel's treble cut [left channel, right channel], Hz */
export function channelCutoffs(head: HeadPose, flat: FlatScreen | null): [number, number] {
  return channelMix(head, flat).cutoffs;
}

export interface ChannelMix {
  gains: ChannelGains;
  cutoffs: [number, number];
}

/** the untouched stereo track */
export const ORIGINAL_MIX: ChannelMix = { gains: ORIGINAL, cutoffs: [OPEN_HZ, OPEN_HZ] };

export function channelMix(head: HeadPose, flat: FlatScreen | null): ChannelMix {
  let anchors: [Anchor, Anchor];
  let pos = head;
  let level = 1;
  if (flat) {
    const half = Math.max(0.05, flat.widthM / 2);
    anchors = [
      { x: -half, z: flat.z },
      { x: half, z: flat.z },
    ];
    const d = Math.hypot(head.x, head.z - flat.z);
    level = d > flat.refDist ? Math.sqrt(flat.refDist / d) : 1;
  } else {
    anchors = sphereAnchors();
    pos = { x: 0, z: 0, yaw: head.yaw };
  }
  const azL = azimuth(pos, anchors[0]);
  const azR = azimuth(pos, anchors[1]);
  const [ll, lr] = earGains(azL);
  const [rl, rr] = earGains(azR);
  return { gains: { ll: ll * level, lr: lr * level, rl: rl * level, rr: rr * level }, cutoffs: [cutoffHz(azL), cutoffHz(azR)] };
}

/**
 * The video's sound through Web Audio: source → (up/down-mixed to stereo) →
 * split → a treble cut per channel → four gains → merged to the two ears. Once an element is routed
 * here it stays routed (Web Audio allows one source per element), so
 * "original" sound is these gains set to ORIGINAL. The element's own
 * volume and mute still apply.
 */
export class SpatialSound {
  private readonly ctx: AudioContext;
  private readonly nodes: AudioNode[];
  private readonly g: Record<keyof ChannelGains, GainNode>;
  private readonly cut: [BiquadFilterNode, BiquadFilterNode];

  constructor(ctx: AudioContext, video: HTMLMediaElement) {
    this.ctx = ctx;
    const source = ctx.createMediaElementSource(video);
    // mono comes out of both channels, 5.1 is mixed down
    const stereo = ctx.createGain();
    stereo.channelCount = 2;
    stereo.channelCountMode = "explicit";
    stereo.channelInterpretation = "speakers";
    const split = ctx.createChannelSplitter(2);
    const merge = ctx.createChannelMerger(2);
    const gain = (v: number) => {
      const n = ctx.createGain();
      n.gain.value = v;
      return n;
    };
    this.g = { ll: gain(1), lr: gain(0), rl: gain(0), rr: gain(1) };
    const lowpass = () => {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = OPEN_HZ;
      // no resonance bump at the cut (Q in dB for a lowpass)
      f.Q.value = -3;
      return f;
    };
    this.cut = [lowpass(), lowpass()];
    source.connect(stereo);
    stereo.connect(split);
    split.connect(this.cut[0], 0);
    split.connect(this.cut[1], 1);
    this.cut[0].connect(this.g.ll);
    this.cut[0].connect(this.g.lr);
    this.cut[1].connect(this.g.rl);
    this.cut[1].connect(this.g.rr);
    this.g.ll.connect(merge, 0, 0);
    this.g.rl.connect(merge, 0, 0);
    this.g.lr.connect(merge, 0, 1);
    this.g.rr.connect(merge, 0, 1);
    merge.connect(ctx.destination);
    this.nodes = [source, stereo, split, merge, ...this.cut, ...Object.values(this.g)];
  }

  /** glides there over a few tens of ms (no clicks while you turn) */
  set(mix: ChannelMix): void {
    const t = this.ctx.currentTime;
    for (const k of ["ll", "lr", "rl", "rr"] as const) this.g[k].gain.setTargetAtTime(mix.gains[k], t, 0.03);
    this.cut[0].frequency.setTargetAtTime(mix.cutoffs[0], t, 0.03);
    this.cut[1].frequency.setTargetAtTime(mix.cutoffs[1], t, 0.03);
  }

  dispose(): void {
    for (const n of this.nodes) n.disconnect();
  }
}
