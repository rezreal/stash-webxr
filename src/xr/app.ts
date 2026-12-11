// The immersive app: three.js renderer on the session the main bundle
// requested, the room (world.ts), the panel (one canvas texture on a flat
// quad, drawn by vrui/), and pointing: every input source's target ray -
// tracked controllers and hands alike - hovers the panel; select (trigger,
// pinch) activates, squeeze goes back, the thumbstick pages.
//
// three.js's world space IS the session's reference space (the scene root is
// never transformed), so panel coordinates go to window.stashXR unchanged.
import * as THREE from "three";
import { VrUi } from "../vrui/controller.ts";
import { ImageCache, drawPanel } from "../vrui/draw.ts";
import { CANVAS_H, CANVAS_W, hitTest, uvToCanvas, type Widget } from "../vrui/widgets.ts";
import type { SceneQuery } from "../stash/scenes.ts";
import type { RunningApp, StartOptions } from "./api.ts";
import { factsRows, sessionFacts, type CapabilityRow, type SessionFacts } from "./capabilities.ts";
import { PANEL_H, PANEL_W, defaultPlacement, placeInFront, screenOf, type Placement } from "./placement.ts";
import { createWorld } from "./world.ts";
import { pageStep, type StickState } from "./stick.ts";
import { firstPoseWatchdog } from "./escape.ts";

/** where the grid was left, so re-entering VR after a scene comes back to it */
let lastQuery: SceneQuery | undefined;

async function pickReferenceSpace(session: XRSession): Promise<"local-floor" | "local"> {
  const granted = session.enabledFeatures;
  if (granted) return granted.includes("local-floor") ? "local-floor" : "local";
  try {
    await session.requestReferenceSpace("local-floor");
    return "local-floor";
  } catch {
    return "local";
  }
}

interface Pointer {
  ctrl: THREE.XRTargetRaySpace;
  source: XRInputSource | null;
  ray: THREE.Line;
  cursor: THREE.Mesh;
  hovered: Widget | undefined;
  stick: StickState;
}

export async function startApp(o: StartOptions): Promise<RunningApp> {
  const { session, control, settings } = o;
  const refType = await pickReferenceSpace(session);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType(refType);
  renderer.xr.setFoveation(0.3);
  await renderer.xr.setSession(session);
  const refSpace = renderer.xr.getReferenceSpace();
  if (!refSpace) throw new Error("webxr: no reference space");
  const baseLayer = renderer.xr.getBaseLayer();
  const renderPath = typeof XRWebGLLayer !== "undefined" && baseLayer instanceof XRWebGLLayer ? "XRWebGLLayer" : "XRProjectionLayer (layers)";

  // with "local" the origin is at the head, not the floor
  const floorY = refType === "local-floor" ? 0 : -1.5;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 200);
  scene.add(camera);
  const world = createWorld(floorY);
  scene.add(world.group);

  // --- panel -------------------------------------------------------------
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("webxr: no 2D canvas");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const panelMat = new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false });
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W, PANEL_H), panelMat);
  scene.add(panel);

  let placement: Placement = defaultPlacement(floorY, settings.panelDistance);
  let placedFromPose = false;
  const applyPlacement = (p: Placement) => {
    placement = p;
    panel.position.set(p.centre.x, p.centre.y, p.centre.z);
    panel.rotation.set(0, p.yaw, 0);
    panel.updateMatrixWorld(true);
  };
  applyPlacement(placement);

  let lastPose: XRViewerPose | undefined;
  const recenter = () => {
    if (!lastPose) return;
    const { position: pp, orientation: q } = lastPose.transform;
    applyPlacement(placeInFront({ x: pp.x, y: pp.y, z: pp.z }, { x: q.x, y: q.y, z: q.z, w: q.w }, settings.panelDistance));
  };

  // --- facts for the readout --------------------------------------------
  let facts: SessionFacts = sessionFacts(session, refType, renderPath);
  const updateFacts = () => {
    facts = sessionFacts(session, refType, renderPath);
    o.onFacts(facts);
    if (ui.state.view === "info") ui.refresh();
  };
  let frameMs = 0;
  const infoRows = (): CapabilityRow[] => [
    ...factsRows(facts),
    { label: "Frame time", value: frameMs ? `${frameMs.toFixed(1)} ms` : "—" },
    ...o.probeRows,
  ];

  // --- ui -----------------------------------------------------------------
  let dirty = true;
  const images = new ImageCache(() => (dirty = true));
  let ending = false;
  const ui = new VrUi({
    source: o.source,
    perPage: settings.perPage,
    initialQuery: lastQuery,
    onChange: () => (dirty = true),
    onRecenter: recenter,
    onExit: () => void endSession(),
    onPlay: (sceneId, startSec) => {
      if (ending) return;
      ending = true;
      lastQuery = ui.state.query;
      o.onPlay(sceneId, startSec);
    },
    infoRows,
  });

  // --- pointers -----------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const tmpMat = new THREE.Matrix4();
  const rayGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
  const rayMat = new THREE.LineBasicMaterial({ color: "#9fd3ff", transparent: true, opacity: 0.6 });
  const cursorGeo = new THREE.RingGeometry(0.008, 0.016, 24);
  const cursorMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9, depthTest: false });

  const hitFor = (p: Pointer): { widget: Widget | undefined; point: THREE.Vector3 } | null => {
    p.ctrl.updateMatrixWorld(true);
    tmpMat.identity().extractRotation(p.ctrl.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(p.ctrl.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tmpMat);
    const hit = raycaster.intersectObject(panel, false)[0];
    if (!hit?.uv) return null;
    const px = uvToCanvas(hit.uv.x, hit.uv.y);
    return { widget: px ? hitTest(ui.widgets(), px.x, px.y) : undefined, point: hit.point };
  };

  const pointers: Pointer[] = [0, 1].map((i) => {
    const ctrl = renderer.xr.getController(i);
    const ray = new THREE.Line(rayGeo, rayMat);
    ray.scale.z = 5;
    ctrl.add(ray);
    const cursor = new THREE.Mesh(cursorGeo, cursorMat);
    cursor.visible = false;
    cursor.renderOrder = 10;
    scene.add(cursor);
    scene.add(ctrl);
    const p: Pointer = { ctrl, source: null, ray, cursor, hovered: undefined, stick: { armed: true } };
    ctrl.addEventListener("connected", (e: { data?: XRInputSource }) => {
      p.source = e.data ?? null;
      // gaze-style sources have no ray worth drawing at the eye
      ray.visible = p.source?.targetRayMode === "tracked-pointer";
      updateFacts();
    });
    ctrl.addEventListener("disconnected", () => {
      p.source = null;
      p.hovered = undefined;
      cursor.visible = false;
      updateFacts();
    });
    ctrl.addEventListener("select", () => {
      // fresh hit: a transient pointer may not have had a frame of hover yet
      const w = hitFor(p)?.widget ?? p.hovered;
      if (w && "action" in w) ui.act(w.action);
    });
    ctrl.addEventListener("squeeze", () => ui.back());
    return p;
  });

  const pulse = (source: XRInputSource | null) => {
    try {
      const act = source?.gamepad?.hapticActuators?.[0] as { pulse?: (v: number, ms: number) => unknown } | undefined;
      void act?.pulse?.(0.15, 12);
    } catch {
      // no haptics
    }
  };

  // --- loop ---------------------------------------------------------------
  const hovered = new Set<Widget>();
  let lastT = 0;
  const fail = (message: string) => {
    if (ending) return;
    console.error(`[webxr] ${message}`);
    o.onFail(message);
    void endSession();
  };
  const watchdog = firstPoseWatchdog(globalThis, () =>
    fail("The headset showed no picture: no head pose arrived within a few seconds, so VR was closed."),
  );
  let errors = 0;
  const loop = (t: number, frame?: XRFrame) => {
    try {
      frameStep(t, frame);
      errors = 0;
    } catch (err) {
      // one bad frame can be a glitch; several in a row is a broken app: get the user out
      console.error("[webxr] frame failed", err);
      if (++errors >= 3) fail(`VR stopped after an error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const frameStep = (t: number, frame?: XRFrame) => {
    if (!frame) return;
    if (lastT) frameMs = frameMs ? frameMs * 0.95 + (t - lastT) * 0.05 : t - lastT;
    lastT = t;
    const pose = frame.getViewerPose(refSpace);
    if (pose) {
      watchdog.posed();
      lastPose = pose;
      if (!placedFromPose) {
        placedFromPose = true;
        recenter();
      }
    }
    control.frame(frame, refSpace);

    const before = [...hovered];
    hovered.clear();
    for (const p of pointers) {
      if (!p.source || !p.ctrl.visible) {
        p.cursor.visible = false;
        continue;
      }
      const hit = hitFor(p);
      if (hit) {
        p.cursor.visible = true;
        p.cursor.position.copy(hit.point);
        p.cursor.quaternion.copy(panel.quaternion);
        p.ray.scale.z = Math.max(0.05, raycaster.ray.origin.distanceTo(hit.point));
      } else {
        p.cursor.visible = false;
        p.ray.scale.z = 5;
      }
      if (hit?.widget !== p.hovered) {
        p.hovered = hit?.widget;
        if (p.hovered) pulse(p.source);
      }
      if (p.hovered) hovered.add(p.hovered);
      const axes = p.source.gamepad?.axes;
      if (axes) {
        const step = pageStep(p.stick, axes);
        if (step) ui.page(step);
      }
    }
    if (before.length !== hovered.size || before.some((w) => !hovered.has(w))) dirty = true;

    if (dirty) {
      dirty = false;
      drawPanel(ctx, ui.widgets(), hovered, images);
      texture.needsUpdate = true;
    }
    world.update(t / 1000);
    renderer.render(scene, camera);
  };

  // --- lifecycle ----------------------------------------------------------
  let resolveEnded!: () => void;
  const ended = new Promise<void>((r) => (resolveEnded = r));
  const onInputs = () => updateFacts();
  session.addEventListener("inputsourceschange", onInputs);
  const teardown = () => {
    watchdog.cancel();
    session.removeEventListener("inputsourceschange", onInputs);
    lastQuery = ui.state.query;
    ui.dispose();
    control.setSession(null, null);
    renderer.setAnimationLoop(null);
    // after three's own sessionend handling
    setTimeout(() => {
      world.dispose();
      panel.geometry.dispose();
      panelMat.dispose();
      texture.dispose();
      rayGeo.dispose();
      rayMat.dispose();
      cursorGeo.dispose();
      cursorMat.dispose();
      renderer.dispose();
      resolveEnded();
    }, 0);
  };
  session.addEventListener("end", teardown, { once: true });

  async function endSession(): Promise<void> {
    ending = true;
    try {
      await session.end();
    } catch {
      // already ended
    }
    await ended;
  }

  control.setScreen(() => screenOf(placement));
  control.setSession(session, refSpace);
  o.onFacts(facts);
  ui.start();
  renderer.setAnimationLoop(loop);

  return { end: endSession, ended };
}
