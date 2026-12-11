// The media-layer fallback: a WebXR media layer (XRMediaBinding) shows a
// <video> through the browser's own compositor, behind three.js's
// projection layer; the screen meshes then draw a transparent hole
// (rgba 0,0,0,0) where the picture is, so it shows through. A flat screen is
// a quad layer, 180° / 360° an equirect layer around the eyes. Needs the
// "layers" feature and three.js on an XRProjectionLayer.
import type { Projection } from "../play/projection.ts";
import { shapeOf, stereoOf } from "../play/projection.ts";

export interface LayerPlace {
  position: { x: number; y: number; z: number };
  orientation: { x: number; y: number; z: number; w: number };
  /** flat: the quad's full size in metres */
  widthM: number;
  heightM: number;
}

/** why a media layer cannot be used here, or null when it can */
export function mediaLayerUnavailable(session: XRSession, baseLayer: unknown): string | null {
  if (typeof XRMediaBinding === "undefined") return "no XRMediaBinding";
  if (typeof XRProjectionLayer === "undefined" || !(baseLayer instanceof XRProjectionLayer)) return "three.js is not on a projection layer";
  const granted = session.enabledFeatures;
  if (granted && !granted.includes("layers")) return "the layers feature was not granted";
  return null;
}

function layoutOf(p: Projection): XRLayerLayout {
  const s = stereoOf(p);
  return s === "sbs" ? "stereo-left-right" : s === "tb" ? "stereo-top-bottom" : "mono";
}

export class MediaLayerScreen {
  private readonly session: XRSession;
  private readonly space: XRReferenceSpace;
  private readonly projLayer: XRLayer;
  private binding: XRMediaBinding | null = null;
  private layer: XRQuadLayer | XREquirectLayer | null = null;
  private key = "";
  private placeKey = "";
  /** for the readout */
  status = "off";

  constructor(session: XRSession, space: XRReferenceSpace, projLayer: XRLayer) {
    this.session = session;
    this.space = space;
    this.projLayer = projLayer;
  }

  get active(): boolean {
    return this.layer !== null;
  }

  /** shows `el` (or keeps showing it, moved to `place`); false if the browser refused */
  show(el: HTMLVideoElement, p: Projection, place: LayerPlace, elId: number): boolean {
    const key = `${elId}:${p}`;
    try {
      if (key !== this.key || !this.layer) {
        this.drop();
        this.binding ??= new XRMediaBinding(this.session);
        const transform = new XRRigidTransform(place.position, place.orientation);
        const layout = layoutOf(p);
        const shape = shapeOf(p);
        this.layer =
          shape === "flat"
            ? this.binding.createQuadLayer(el, { space: this.space, layout, transform, width: place.widthM, height: place.heightM })
            : this.binding.createEquirectLayer(el, {
                space: this.space,
                layout,
                transform,
                radius: 0,
                centralHorizontalAngle: shape === "180" ? Math.PI : 2 * Math.PI,
                upperVerticalAngle: Math.PI / 2,
                lowerVerticalAngle: -Math.PI / 2,
              });
        this.key = key;
        this.placeKey = "";
        this.session.updateRenderState({ layers: [this.layer, this.projLayer] });
        this.status = `on (${shape === "flat" ? "quad" : "equirect"}, ${layout})`;
      }
      const pk = [place.position.x, place.position.y, place.position.z, place.orientation.y, place.orientation.w, place.widthM].map((n) => n.toFixed(3)).join();
      if (pk !== this.placeKey) {
        this.placeKey = pk;
        this.layer.transform = new XRRigidTransform(place.position, place.orientation);
        if ("width" in this.layer && shapeOf(p) === "flat") {
          this.layer.width = place.widthM;
          this.layer.height = place.heightM;
        }
      }
      return true;
    } catch (err) {
      this.status = `refused: ${err instanceof Error ? err.message : String(err)}`;
      this.drop();
      return false;
    }
  }

  private drop(): void {
    if (!this.layer) return;
    try {
      this.session.updateRenderState({ layers: [this.projLayer] });
    } catch {
      // the session ended
    }
    try {
      this.layer.destroy();
    } catch {
      // gone
    }
    this.layer = null;
    this.key = "";
  }

  hide(): void {
    this.drop();
    if (this.status.startsWith("on")) this.status = "off";
  }
}
