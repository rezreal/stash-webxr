// The immersive app: three.js renderer on the session the main bundle
// requested, and the library room - the hall (world.ts), the shelves of
// cover cards (shelves.ts) and the console panel (one canvas texture on a
// tilted quad, drawn by vrui/). Pointing: every input source's target ray -
// tracked controllers and hands alike - hovers cards and console; select
// (trigger, pinch) picks a cover or presses a console button, squeeze goes
// back, the thumbstick turns the library's pages. The console's Hand test
// view logs every select / squeeze per input source and draws hand joints.
//
// three.js's world space IS the session's reference space (the scene root is
// never transformed); the room hangs off a rig placed under the viewer, and
// window.stashXR.screen() reads the console's world transform.
//
// Focus mode (window.stashXR.focusVideo, or a session from stashXR.enter):
// another plugin's page video alone, on the player's meshes (focus.ts), with
// that plugin's HUD canvases under it. Nothing else is drawn: VR is a dark
// void, AR is passthrough. Pointers only hit HUDs, and a ray shows only while
// it points at one. HUDs also show while the in-VR player plays a library
// scene: beside the console, to the right, where a select on them goes to
// the HUD and not to the console.
//
// window.stashXR.playback() follows what plays: the in-VR player's element
// ("library"), or focus mode's page element ("page", re-read every frame, so
// a swapped element is announced).
//
// Passthrough: an AR session shows either the hall (opaque, like VR) or the
// viewer's own room, switched on the console without a new session. A scene
// can keep its own choice (its webxr_view field); the room's applies
// otherwise. A VR session has no switch.
import * as THREE from "three";
import { VrUi } from "../vrui/controller.ts";
import { ImageCache, drawPanel } from "../vrui/draw.ts";
import { CANVAS_H, CANVAS_W, hitTest, sliderValue, uvToCanvas, type PlayerCmd, type Widget } from "../vrui/widgets.ts";
import type { SceneDetail, SceneQuery } from "../stash/scenes.ts";
import type { RunningApp, StartOptions } from "./api.ts";
import { describeInputSource, factsRows, sessionFacts, type CapabilityRow, type SessionFacts } from "./capabilities.ts";
import { HandTestLog, type HandEventType } from "../vrui/handTest.ts";
import { CONSOLE_DIST, CONSOLE_DROP, CONSOLE_TILT, PANEL_H, PANEL_W, defaultRig, rigFromPose, type Rig } from "./placement.ts";
import { createWorld } from "./world.ts";
import { domProbe, paletteFor } from "../theme/read.ts";
import { publicPalette } from "../theme/public.ts";
import { Shelves, type CardHit } from "./shelves.ts";
import { performerCard, sceneCard } from "../room/cards.ts";
import { capacity } from "../room/shelfLayout.ts";
import type { HudEntry, StashXRGaze, StashXRScreen } from "../contract.ts";
import { FocusScreen } from "./focus.ts";
import { VideoDebugPanel, elementFacts } from "./videoDebug.ts";
import type { VideoProbe } from "../play/videoDebug.ts";
import { DIAGNOSIS_TEXT, PictureWatch, nextFallback, type Fallback } from "../play/pictureWatch.ts";
import { PixelProbe, decodedFrames } from "./pictureProbe.ts";
import { MediaLayerScreen, mediaLayerUnavailable } from "./mediaLayer.ts";
import { elementId } from "./player.ts";
import { hudPlaces, hudPx, sideHudPlaces } from "../play/focus.ts";
import { shelfLabel, type ListPage, type Loadable } from "../vrui/layout.ts";
import { pageStep, zoomAxis, type StickState } from "./stick.ts";
import { yawOf, type HeadPose } from "../play/spatialAudio.ts";
import { gazeOnPicture } from "../play/gaze.ts";

/** the thumbstick zoom's speed at full tilt */
const ZOOM_M_PER_SEC = 2.5;
import { firstPoseWatchdog } from "./escape.ts";
import { ScenePlayer } from "./player.ts";
import { DEFAULT_PREFS, parsePrefs, type PlayerPrefs } from "../play/progress.ts";

/** shelves at 3 m * this in AR */
const AR_SHELF_SCALE = 0.6;

/** where the library was left, so re-entering VR after a scene comes back to it */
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
  /** canvas px under the ray on the console, for sliders */
  px: { x: number; y: number } | undefined;
  card: CardHit | null;
  stick: StickState;
  /** the hand test view's marker where the last select pointed */
  clickMarker: THREE.Mesh;
  /** three.js's hand space for this slot (joints appear when a hand connects) */
  hand: THREE.XRHandSpace;
}

function listValue(l: Loadable<ListPage>): ListPage | undefined {
  return "value" in l ? l.value : undefined;
}

export async function startApp(o: StartOptions): Promise<RunningApp> {
  const { session, control } = o;
  // AR: the headset's passthrough shows through wherever nothing is drawn;
  // drawing the hall's opaque background makes it a VR room again
  const blend = session.environmentBlendMode;
  const canPassthrough = o.mode === "immersive-ar" || (blend !== undefined && blend !== "opaque");
  /** the room's choice (the sidebar's Passthrough button) */
  let roomPassthrough = canPassthrough && o.passthrough !== false;
  const refType = await pickReferenceSpace(session);
  // the colors: stash's theme as the page shows it now, or the clinical look
  const palette = paletteFor(o.settings.colors, o.settings.colors === "theme" ? domProbe(document) : null);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: canPassthrough, powerPreference: "high-performance" });
  if (canPassthrough) renderer.setClearColor(0x000000, 0);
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
  const roomBg = new THREE.Color(palette.room.background);
  const voidBg = new THREE.Color(palette.room.void);
  scene.background = roomPassthrough ? null : o.focusOnly ? voidBg : roomBg;
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 200);
  scene.add(camera);

  // rig: at the floor under the viewer, turned to their heading; `eyes` is at eye height
  const rigGroup = new THREE.Group();
  const eyes = new THREE.Group();
  rigGroup.add(eyes);
  scene.add(rigGroup);
  const world = createWorld({ palette });
  rigGroup.add(world.group);
  const shelves = new Shelves(renderer.capabilities.getMaxAnisotropy(), palette);
  eyes.add(shelves.group);
  // in a real room 3 m shelves would stand in or behind the walls: scaled about
  // the eyes, they come to 1.8 m and look exactly as large as in VR (stageRoom)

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
  panel.position.set(0, -CONSOLE_DROP, -CONSOLE_DIST);
  panel.rotation.set(-CONSOLE_TILT, 0, 0);
  eyes.add(panel);
  // a thin stand under the console, so it reads as an object in the room
  const standMat = new THREE.MeshLambertMaterial({ color: palette.room.board });
  const standGeo = new THREE.BoxGeometry(0.06, 1, 0.06);
  const stand = new THREE.Mesh(standGeo, standMat);
  eyes.add(stand);

  const applyRig = (r: Rig) => {
    rigGroup.position.set(r.x, r.floorY, r.z);
    rigGroup.rotation.set(0, r.yaw, 0);
    eyes.position.y = r.eye;
    // stand from the floor to the console's lower edge
    const bottom = r.eye - CONSOLE_DROP - (PANEL_H / 2) * Math.cos(CONSOLE_TILT);
    stand.scale.y = Math.max(0.05, bottom);
    stand.position.set(0, -r.eye + bottom / 2, -CONSOLE_DIST + 0.05);
    rigGroup.updateMatrixWorld(true);
  };
  applyRig(defaultRig(floorY));
  let placedFromPose = false;

  let lastPose: XRViewerPose | undefined;
  const recenter = () => {
    if (!lastPose) return;
    const { position: pp, orientation: q } = lastPose.transform;
    applyRig(rigFromPose({ x: pp.x, y: pp.y, z: pp.z }, { x: q.x, y: q.y, z: q.z, w: q.w }, floorY));
  };

  const screen = (): StashXRScreen | null => {
    const video = focusScreen ?? player;
    if (!video && inFocus()) return null;
    if (video) {
      // the video screen (or the stand-in plane ahead on a sphere), see projection.ts screenSpec
      const spec = video.screenLocal();
      const k = arScale();
      eyes.updateMatrixWorld(true);
      const origin = eyes.localToWorld(new THREE.Vector3(0, spec.centre.y * k, spec.centre.z * k));
      const q = eyes.getWorldQuaternion(new THREE.Quaternion());
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      return {
        origin: { x: origin.x, y: origin.y, z: origin.z },
        right: { x: right.x, y: right.y, z: right.z },
        up: { x: up.x, y: up.y, z: up.z },
        widthM: spec.widthM * k,
        heightM: spec.heightM * k,
        viewport: spec.viewport,
        content: "video",
        frameRect: spec.frameRect,
      };
    }
    panel.updateMatrixWorld(true);
    const e = panel.matrixWorld.elements;
    const right = new THREE.Vector3(e[0], e[1], e[2]).normalize();
    const up = new THREE.Vector3(e[4], e[5], e[6]).normalize();
    return {
      origin: { x: e[12]!, y: e[13]!, z: e[14]! },
      right: { x: right.x, y: right.y, z: right.z },
      up: { x: up.x, y: up.y, z: up.z },
      widthM: PANEL_W,
      heightM: PANEL_H,
      viewport: { width: CANVAS_W, height: CANVAS_H },
      content: "console",
    };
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
  const libraryPerPage = capacity("library");

  // --- in-VR player -------------------------------------------------------
  let player: ScenePlayer | null = null;
  /** passthrough now: the scene's own choice while one plays, else the room's */
  const seeThrough = (): boolean => canPassthrough && (player?.passthrough() ?? roomPassthrough);
  /** AR: the shelves, the player and focus mode closer, same apparent size */
  const arScale = (): number => (seeThrough() ? AR_SHELF_SCALE : 1);
  // the video readout: the setting shows it always, a lasting problem on its own
  const videoDebug = new VideoDebugPanel();
  eyes.add(videoDebug.mesh);
  let frameError: { message: string; at: number } | null = null;
  let loggedProblem: string | null = null;
  const probeVideo = (nowMs: number): VideoProbe | null => {
    const base = {
      docVisibility: document.visibilityState,
      sessionVisibility: session.visibilityState ?? "?",
      blendMode: session.environmentBlendMode ?? "?",
      frameError: frameError && nowMs - frameError.at < 10000 ? frameError.message : null,
      diagnosis: DIAGNOSIS_TEXT[watch.diagnosis],
      diagnosisBad: watch.diagnosis === "audio-only" || watch.diagnosis === "frames-stopped" || watch.diagnosis === "black",
      fallback: fallbackNote,
      decodedFps: shownElement() && decodedFrames(shownElement()!) !== null ? watch.framesPerSec : null,
      pixels: pixelProbe.probe(shownElement(), nowMs),
      media: mediaText(),
      mirror: focusScreen?.mirrorText() ?? null,
    };
    const f = focusScreen;
    if (f || o.focusOnly) {
      return {
        mode: "focus",
        requested: !!f,
        ...elementFacts(f?.element() ?? null),
        uploads: f?.uploads() ?? 0,
        screenVisible: f?.screenVisible ?? false,
        projection: f?.current().projection ?? "-",
        ...base,
      };
    }
    if (player) {
      return { mode: "player", requested: true, ...elementFacts(player.video), uploads: player.uploads(), screenVisible: true, projection: player.currentProjection(), ...base };
    }
    return null;
  };
  // --- picture watch: no picture although the video plays -> fallbacks (play/pictureWatch.ts)
  const watch = new PictureWatch();
  const pixelProbe = new PixelProbe();
  const tried = new Set<Fallback>();
  let watchTarget: object | null = null;
  let fallbackNote = "none";
  let switching = false;
  let mediaOn = false;
  const mediaWhyNot = mediaLayerUnavailable(session, baseLayer);
  const mediaLayer = mediaWhyNot ? null : new MediaLayerScreen(session, refSpace, baseLayer as XRLayer);
  const mediaText = () => (mediaLayer ? mediaLayer.status : `unavailable: ${mediaWhyNot}`);
  const shownElement = (): HTMLVideoElement | null => (focusScreen ? focusScreen.element() : player ? player.video : null);
  const tmpV = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const mediaOff = (target: { setPunch(on: boolean): void } | null) => {
    mediaOn = false;
    mediaLayer?.hide();
    target?.setPunch(false);
  };
  const applyFallback = (f: Fallback, target: FocusScreen | ScenePlayer, nowMs: number) => {
    tried.add(f);
    console.warn(`[webxr] picture: ${watch.diagnosis} -> fallback ${f}`);
    if (f === "mirror") {
      const ok = target instanceof FocusScreen && target.useDirectMirror();
      fallbackNote = fallbackNote === "none" ? (ok ? "direct mirror" : "mirror: no stream") : `${fallbackNote} + ${ok ? "direct mirror" : "mirror: no stream"}`;
      watch.reset(nowMs);
      return;
    }
    if (f === "media-layer") {
      mediaOn = true;
      target.setPunch(true);
      fallbackNote = fallbackNote === "none" ? "media layer" : `${fallbackNote} + media layer`;
      watch.reset(nowMs);
      return;
    }
    switching = true;
    fallbackNote = fallbackNote === "none" ? "transcode (starting)" : `${fallbackNote} + transcode (starting)`;
    void target.useTranscode().then((ok) => {
      switching = false;
      const label = ok ? `transcode (${target.transcodeLabel ?? "?"})` : "transcode: none available";
      fallbackNote = fallbackNote.replace("transcode (starting)", label);
      watch.reset(performance.now());
    });
  };
  const pictureFrame = (nowMs: number) => {
    const target = focusScreen ?? player;
    if (target !== watchTarget) {
      if (watchTarget && mediaOn) mediaOff(null);
      watchTarget = target;
      tried.clear();
      fallbackNote = "none";
      watch.reset(nowMs);
    }
    if (!target) return;
    const el = shownElement();
    const d = watch.sample({
      nowMs,
      found: !!el,
      playing: !!el && !el.paused && !el.ended,
      currentTime: el?.currentTime ?? 0,
      readyState: el?.readyState ?? 0,
      videoWidth: el?.videoWidth ?? 0,
      decodedFrames: el ? decodedFrames(el) : null,
      pixels: pixelProbe.probe(el, nowMs),
    });
    if (!switching) {
      const f = nextFallback(d, tried, (x) => (x === "mirror" ? target === focusScreen : x === "transcode" || mediaLayer !== null));
      if (f) applyFallback(f, target, nowMs);
    }
    if (mediaOn && mediaLayer && el) {
      // where the screen is: rig-local spec -> refSpace (three's world)
      const spec = target.screenLocal();
      const k = arScale();
      eyes.updateMatrixWorld(true);
      eyes.getWorldQuaternion(tmpQ);
      const flat = !target.immersive();
      if (flat) eyes.localToWorld(tmpV.set(0, spec.centre.y * k, spec.centre.z * k));
      else eyes.getWorldPosition(tmpV);
      const p = focusScreen ? focusScreen.current().projection : (player?.currentProjection() ?? "flat");
      const ok = mediaLayer.show(el, p, { position: { x: tmpV.x, y: tmpV.y, z: tmpV.z }, orientation: { x: tmpQ.x, y: tmpQ.y, z: tmpQ.z, w: tmpQ.w }, widthM: spec.widthM * k, heightM: spec.heightM * k }, elementId(el));
      if (!ok) {
        console.warn(`[webxr] picture: media layer ${mediaLayer.status}`);
        fallbackNote = fallbackNote.replace("media layer", `media layer ${mediaLayer.status}`);
        mediaOff(target);
      }
    }
  };
  const debugFrame = (nowMs: number) => {
    pictureFrame(nowMs);
    videoDebug.frame(probeVideo(nowMs), o.settings.videoDebug, nowMs);
    // also in the console, for remote devtools: once per new problem
    const problem = videoDebug.stats.persistentProblem(nowMs);
    if (problem !== loggedProblem) {
      loggedProblem = problem;
      if (problem) console.warn(`[webxr] video problem: ${problem}\n${videoDebug.text(nowMs)}`);
    }
  };
  let prefs: PlayerPrefs = DEFAULT_PREFS;
  o.source
    .uiConfig()
    .then((u) => (prefs = parsePrefs(u)))
    .catch(() => {
      // stash's defaults
    });
  const storage = (() => {
    try {
      return globalThis.localStorage;
    } catch {
      return undefined;
    }
  })();
  /** lights of the hall, to dim them while a scene plays on the flat screen */
  const lights: { light: THREE.Light; intensity: number }[] = [];
  world.group.traverse((obj) => {
    if ((obj as THREE.Light).isLight) lights.push({ light: obj as THREE.Light, intensity: (obj as THREE.Light).intensity });
  });
  /** the hall's meshes as they were; the lights stay on for the stand */
  const hallMeshes = world.group.children
    .filter((c) => !(c as THREE.Light).isLight)
    .map((c) => ({ obj: c, visible: c.visible, glow: !!((c as THREE.Mesh).material as THREE.Material | undefined)?.transparent }));
  // the hall first: a cut-out video (render order -1) is drawn over it
  world.group.traverse((c) => (c.renderOrder = -2));
  const setConsole = (visible: boolean) => {
    panel.visible = visible && !inFocus();
    stand.visible = panel.visible;
    dirty = true;
  };
  /** the room around the player: shelves away, the hall dimmed (flat) or hidden (sphere); focus mode: nothing */
  const stageRoom = () => {
    const p = player;
    const focus = inFocus();
    shelves.group.visible = !p && !focus;
    const pt = seeThrough();
    // a cut-out scene around you stands in the hall: walls and floor stay, a
    // little dimmed; the glows (drawn after it) go, so they do not shine through the performers
    const keyed = !!p?.keyed();
    const around = !!p?.immersive();
    for (const m of hallMeshes) m.obj.visible = m.visible && !pt && !focus && !(around && !keyed) && !(around && keyed && m.glow);
    const dimTo = p ? (keyed ? 0.6 : 0.25) : 1;
    for (const l of lights) l.light.intensity = l.intensity * dimTo;
    world.dim(dimTo);
    if (p || focus) shelves.setHovered(null);
    scene.background = pt ? null : focus ? voidBg : roomBg;
    const k = arScale();
    shelves.group.scale.setScalar(k);
    focusGroup.scale.setScalar(k);
    p?.group.scale.setScalar(k);
    panel.visible = panel.visible && !focus;
    stand.visible = panel.visible;
  };

  // --- focus mode ---------------------------------------------------------
  /** the focus group: the page video and the HUDs, scaled like the player in AR */
  const focusGroup = new THREE.Group();
  eyes.add(focusGroup);
  let focusScreen: FocusScreen | null = null;
  const inFocus = () => o.focusOnly || focusScreen !== null;
  const startFocus = (req: NonNullable<ReturnType<typeof control.focus>>) => {
    if (focusScreen?.request === req) return;
    stopFocusScreen();
    // a library scene playing: its console goes back to the details (and stops it, via onStopPlayer)
    if (player) ui.stopPlayer();
    void stopPlayer();
    const f = new FocusScreen(req, o.source, storage, (...a) => console.warn(...a));
    focusScreen = f;
    focusGroup.add(f.group);
    stageRoom();
    setConsole(false);
  };
  const stopFocusScreen = () => {
    const f = focusScreen;
    if (!f) return;
    focusScreen = null;
    if (!player) control.setPlayback(null);
    focusGroup.remove(f.group);
    f.dispose();
  };
  const syncFocus = () => {
    const req = control.focus();
    if (req) startFocus(req);
    // a session started for the focus keeps showing it: release() changes nothing there
    else if (focusScreen && !o.focusOnly) {
      stopFocusScreen();
      stageRoom();
      setConsole(true);
      syncShelves = true;
    }
  };

  // HUDs: one quad each, texture uploaded at creation and after update()
  interface HudView {
    entry: HudEntry;
    mesh: THREE.Mesh;
    texture: THREE.CanvasTexture;
    version: number;
  }
  const hudGeo = new THREE.PlaneGeometry(1, 1);
  const hudViews = new Map<HudEntry, HudView>();
  /** the HUD quads, rig-local (focus places are scaled for AR by hand, side places are not) */
  const hudGroup = new THREE.Group();
  eyes.add(hudGroup);
  const syncHuds = () => {
    const live = control.huds();
    for (const [entry, v] of hudViews) {
      if (live.includes(entry)) continue;
      hudViews.delete(entry);
      hudGroup.remove(v.mesh);
      (v.mesh.material as THREE.Material).dispose();
      v.texture.dispose();
    }
    for (const entry of live) {
      if (hudViews.has(entry)) continue;
      const texture = new THREE.CanvasTexture(entry.canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      const mesh = new THREE.Mesh(hudGeo, new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false }));
      mesh.renderOrder = 5;
      mesh.visible = false;
      hudGroup.add(mesh);
      hudViews.set(entry, { entry, mesh, texture, version: entry.version });
    }
  };
  /**
   * every frame: HUDs under the screen in focus mode (scaled like it in AR),
   * beside the console while a library scene plays, hidden otherwise; fresh
   * textures after update()
   */
  const layoutHuds = () => {
    const focus = inFocus();
    const show = focus || player !== null;
    const views = control.huds().map((e) => hudViews.get(e)).filter((v): v is HudView => !!v);
    const sizes = views.map((v) => ({ widthM: v.entry.widthM, canvasW: v.entry.canvas.width, canvasH: v.entry.canvas.height }));
    const cur = focusScreen?.current() ?? { projection: "flat" as const, w: 1920, h: 1080 };
    const k = focus ? arScale() : 1;
    const places = focus ? hudPlaces(cur.projection, cur.w, cur.h, sizes) : sideHudPlaces(sizes);
    views.forEach((v, i) => {
      const pl = places[i]!;
      v.mesh.visible = show;
      v.mesh.position.set(pl.x * k, pl.y * k, pl.z * k);
      v.mesh.rotation.set(-pl.tilt, pl.yaw, 0, "YXZ");
      v.mesh.scale.set(pl.widthM * k, pl.heightM * k, 1);
      if (v.entry.version !== v.version) {
        v.version = v.entry.version;
        v.texture.needsUpdate = true;
      }
    });
  };
  const offFocus = control.onFocusChange(() => {
    if (ending) return;
    syncFocus();
    syncHuds();
  });
  const startPlayer = (scene: SceneDetail, startSec: number): boolean => {
    if (ending || inFocus()) return false;
    void stopPlayer();
    const p = new ScenePlayer({
      scene,
      startSec,
      source: o.source,
      prefs,
      storage,
      onChange: () => (playerChanged = true),
      log: (...a) => console.warn(...a),
    });
    player = p;
    control.setPlayback({ sceneId: scene.id, video: p.video, source: "library" });
    eyes.add(p.group);
    stageRoom();
    setConsole(true);
    ui.showPlayer(playerView(p));
    return true;
  };
  const stopPlayer = async (): Promise<void> => {
    const p = player;
    if (!p) return;
    player = null;
    if (!focusScreen) control.setPlayback(null);
    eyes.remove(p.group);
    stageRoom();
    setConsole(true);
    syncShelves = true;
    await p.stop();
  };
  /** what the console shows of the player, with the passthrough switch */
  const playerView = (p: ScenePlayer) => ({ ...p.view(), passthrough: canPassthrough ? seeThrough() : null });
  const playerCommand = (cmd: PlayerCmd, value?: number) => {
    if (cmd.cmd === "hideConsole") return setConsole(!panel.visible);
    if (cmd.cmd === "passthrough") {
      if (player && canPassthrough) player.setPassthrough(!seeThrough());
      stageRoom();
      playerChanged = true;
      return;
    }
    player?.command(cmd, value);
    // the hall shows or hides with the projection and the cut-out
    if (cmd.cmd === "projection" || cmd.cmd === "key") stageRoom();
    playerChanged = true;
  };
  let playerChanged = false;
  const ui = new VrUi({
    source: o.source,
    perPage: libraryPerPage,
    initialQuery: lastQuery,
    onChange: () => {
      dirty = true;
      syncShelves = true;
    },
    onRecenter: recenter,
    passthrough: () => (canPassthrough ? roomPassthrough : null),
    onPassthrough: () => {
      if (!canPassthrough) return;
      roomPassthrough = !roomPassthrough;
      stageRoom();
    },
    onExit: () => void endSession(),
    playInVr: startPlayer,
    onPlayer: playerCommand,
    onStopPlayer: () => void stopPlayer(),
    infoRows,
    handTest: () => handLog.view(),
    onClearHandLog: () => {
      handLog.clear(performance.now());
      for (const p of pointers) p.clickMarker.visible = false;
      ui.refresh();
    },
  });
  const handLog = new HandTestLog(2, 12, performance.now());
  const handView = () => ui.state.view === "hands";
  let handsPending = false;
  let handsDrawn = 0;

  // --- pointers -----------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const tmpMat = new THREE.Matrix4();
  const rayGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
  const rayMat = new THREE.LineBasicMaterial({ color: palette.room.ray, transparent: true, opacity: 0.6 });
  const cursorGeo = new THREE.RingGeometry(0.008, 0.016, 24);
  const cursorMat = new THREE.MeshBasicMaterial({ color: palette.room.cursor, transparent: true, opacity: 0.9, depthTest: false });

  /** what the pointer's ray hits first: a console widget (or the console itself) or a cover card */
  type Hit = { widget: Widget | undefined; card: CardHit | null; point: THREE.Vector3; px?: { x: number; y: number }; hud?: HudEntry };
  const hitFor = (p: Pointer): Hit | null => {
    p.ctrl.updateMatrixWorld(true);
    tmpMat.identity().extractRotation(p.ctrl.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(p.ctrl.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tmpMat);
    if (inFocus()) {
      // focus mode: only HUDs take the pointer
      const meshes = [...hudViews.values()].filter((v) => v.mesh.visible).map((v) => v.mesh);
      const h = meshes.length ? raycaster.intersectObjects(meshes, false)[0] : undefined;
      const view = h && [...hudViews.values()].find((v) => v.mesh === h.object);
      const px = view && h.uv ? hudPx(h.uv.x, h.uv.y, view.entry.canvas.width, view.entry.canvas.height) : null;
      return view && px ? { widget: undefined, card: null, point: h.point, px, hud: view.entry } : null;
    }
    const onPanel = panel.visible ? raycaster.intersectObject(panel, false)[0] : undefined;
    // library playback: HUDs beside the console take the pointer like the console does
    const hudMeshes = player ? [...hudViews.values()].filter((v) => v.mesh.visible).map((v) => v.mesh) : [];
    const onHud = hudMeshes.length ? raycaster.intersectObjects(hudMeshes, false)[0] : undefined;
    if (onHud && (!onPanel || onHud.distance < onPanel.distance)) {
      const view = [...hudViews.values()].find((v) => v.mesh === onHud.object);
      const px = view && onHud.uv ? hudPx(onHud.uv.x, onHud.uv.y, view.entry.canvas.width, view.entry.canvas.height) : null;
      if (view && px) return { widget: undefined, card: null, point: onHud.point, px, hud: view.entry };
    }
    const card = player ? null : shelves.raycast(raycaster);
    if (card && (!onPanel || card.distance < onPanel.distance)) return { widget: undefined, card, point: card.point };
    if (!onPanel?.uv) {
      // the video screen: a point for the cursor, nothing to press
      const onScreen = player?.hitProxy ? raycaster.intersectObject(player.hitProxy, false)[0] : undefined;
      return onScreen ? { widget: undefined, card: null, point: onScreen.point } : null;
    }
    const px = uvToCanvas(onPanel.uv.x, onPanel.uv.y);
    return { widget: px ? hitTest(ui.widgets(), px.x, px.y) : undefined, card: null, point: onPanel.point, px };
  };
  const press = (w: Widget, px: { x: number; y: number } | undefined) => {
    if (!("action" in w)) return;
    ui.act(w.action, w.kind === "slider" && px ? sliderValue(w.rect, px.x) : undefined);
  };

  const pickCard = (hit: CardHit) => {
    const c = hit.card;
    // a performer: the library, filtered to them (the cards change under you)
    if (c.kind === "performer") return ui.act({ type: "showPerformer", performer: { id: c.id, name: c.title.replace(/^♥ /, "") } });
    ui.act({ type: "open", sceneId: c.id });
    shelves.pick(hit.slot, c);
  };

  // --- hand test: joint dots, click markers, the event log ----------------
  const handsRoot = new THREE.Group();
  scene.add(handsRoot);
  const jointGeo = new THREE.SphereGeometry(1, 10, 8);
  const jointMat = new THREE.MeshBasicMaterial({ color: "#ffb347" });
  const tipMat = new THREE.MeshBasicMaterial({ color: "#ff5a5a" });
  const markerGeo = new THREE.SphereGeometry(0.012, 16, 12);
  const markerHitMat = new THREE.MeshBasicMaterial({ color: "#4cd964", depthTest: false });
  const markerMissMat = new THREE.MeshBasicMaterial({ color: "#ff3b30", depthTest: false });
  const PINCH_TIPS = ["thumb-tip", "index-finger-tip"];
  /** a dot on every joint three.js has made for the hand so far */
  const dressHand = (hand: THREE.XRHandSpace) => {
    for (const [name, joint] of Object.entries(hand.joints)) {
      if (!joint || joint.userData.dot) continue;
      const dot = new THREE.Mesh(jointGeo, PINCH_TIPS.includes(name) ? tipMat : jointMat);
      joint.userData.dot = dot;
      joint.add(dot);
    }
    for (const joint of Object.values(hand.joints)) {
      const dot = joint?.userData.dot as THREE.Mesh | undefined;
      if (dot && joint) dot.scale.setScalar(Math.max(0.004, joint.jointRadius ?? 0.008));
    }
  };
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const pinchMm = (hand: THREE.XRHandSpace): number | null => {
    const a = hand.joints["thumb-tip"];
    const b = hand.joints["index-finger-tip"];
    if (!a?.visible || !b?.visible) return null;
    return a.getWorldPosition(tmpA).distanceTo(b.getWorldPosition(tmpB)) * 1000;
  };
  const targetText = (hit: Hit | null): string => {
    if (!hit) return "nothing";
    if (hit.card) return `${hit.card.card.kind === "performer" ? "performer" : "cover"}: ${hit.card.card.title}`;
    if (hit.hud) return "HUD";
    const w = hit.widget;
    if (w && (w.kind === "button" || w.kind === "chip")) return `console: ${w.label}`;
    if (w) return "console: slider";
    return hit.px ? "console" : "video screen";
  };
  const logEvent = (i: number, p: Pointer, type: HandEventType, target = "") => {
    handLog.event(i, p.source?.handedness ?? "?", type, target, performance.now());
    if (handView()) ui.refresh();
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
    const clickMarker = new THREE.Mesh(markerGeo, markerHitMat);
    clickMarker.visible = false;
    clickMarker.renderOrder = 11;
    handsRoot.add(clickMarker);
    const hand = renderer.xr.getHand(i);
    handsRoot.add(hand);
    const p: Pointer = { ctrl, source: null, ray, cursor, hovered: undefined, px: undefined, card: null, stick: { armed: true }, clickMarker, hand };
    ctrl.addEventListener("connected", (e: { data?: XRInputSource }) => {
      p.source = e.data ?? null;
      // gaze-style sources have no ray worth drawing at the eye
      ray.visible = p.source?.targetRayMode === "tracked-pointer" && !inFocus();
      updateFacts();
      logEvent(i, p, "connected", p.source ? describeInputSource(p.source) : "");
    });
    ctrl.addEventListener("disconnected", () => {
      logEvent(i, p, "disconnected");
      p.source = null;
      p.hovered = undefined;
      p.card = null;
      cursor.visible = false;
      updateFacts();
    });
    for (const type of ["selectstart", "selectend", "squeezestart", "squeezeend"] as const) {
      ctrl.addEventListener(type, () => logEvent(i, p, type, targetText(hitFor(p))));
    }
    ctrl.addEventListener("select", () => {
      // a select is a user gesture: wakes an audio context the browser held back
      if (o.audio && o.audio.state === "suspended") void o.audio.resume().catch(() => undefined);
      // fresh hit: a transient pointer may not have had a frame of hover yet
      const hit = hitFor(p);
      // a HUD's select is the HUD's (focus mode, or beside the console in library playback): it never reaches the console
      if (hit?.hud && hit.px) return hit.hud.select(hit.px.x, hit.px.y);
      if (inFocus()) return;
      if (handView()) {
        logEvent(i, p, "select", targetText(hit));
        // the marker: where the ray hit, or 1.5 m along it (red) when it hit nothing
        clickMarker.material = hit ? markerHitMat : markerMissMat;
        clickMarker.position.copy(hit ? hit.point : raycaster.ray.at(1.5, tmpA));
        clickMarker.visible = true;
        // covers are not picked here, so the test stays on screen; console buttons still work
        if (hit?.widget) press(hit.widget, hit.px);
        return;
      }
      if (hit?.card) return pickCard(hit.card);
      // the console hidden while playing: any click brings it back
      if (player && !panel.visible) return setConsole(true);
      const w = hit ? hit.widget : p.hovered;
      if (w) press(w, hit ? hit.px : p.px);
    });
    // while playing, grip hides / shows the console; otherwise it goes back (not on the hand test)
    ctrl.addEventListener("squeeze", () => {
      if (inFocus()) return;
      if (handView()) return logEvent(i, p, "squeeze", targetText(hitFor(p)));
      if (player) setConsole(!panel.visible);
      else ui.back();
    });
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
  /** the frame time of lastPose (performance.now()'s clock), for gaze() */
  let lastPoseAt = 0;
  let syncShelves = true;
  let lastSec = 0;
  const updateShelves = () => {
    const st = ui.state;
    if (st.browse === "performers") {
      const l = st.performerList;
      shelves.setBay("library", l.status === "ready" ? l.value.performers.map(performerCard) : l.status === "error" ? [] : null, shelfLabel(st, libraryPerPage));
    } else {
      const list = listValue(st.list);
      shelves.setBay("library", st.list.status === "ready" ? list!.scenes.map(sceneCard) : st.list.status === "error" ? [] : null, shelfLabel(st, libraryPerPage));
    }
    // the picked cover goes back when the details close
    if (ui.openSceneId() === null || ui.openSceneId() !== shelves.pickedSceneId()) shelves.release();
  };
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
      frameError = { message: err instanceof Error ? err.message : String(err), at: performance.now() };
      if (++errors >= 3) fail(`VR stopped after an error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  // the head in the rig's frame (unscaled m; yaw + = turned right), for spatial sound
  const headPos = new THREE.Vector3();
  const headDir = new THREE.Vector3();
  const headQ = new THREE.Quaternion();
  const rigQ = new THREE.Quaternion();
  const headInRig = (pose: XRViewerPose): HeadPose => {
    const { position: p, orientation: q } = pose.transform;
    eyes.updateMatrixWorld(true);
    headPos.set(p.x, p.y, p.z);
    eyes.worldToLocal(headPos);
    headQ.set(q.x, q.y, q.z, q.w);
    eyes.getWorldQuaternion(rigQ).invert();
    headDir.set(0, 0, -1).applyQuaternion(headQ).applyQuaternion(rigQ);
    return { x: headPos.x, z: headPos.z, yaw: yawOf(headDir.x, headDir.z) };
  };

  // gaze(): the head's forward ray, taken into the picture group's frame
  // (zoom and AR scale included) and met with the real projection
  const gazeO = new THREE.Vector3();
  const gazeD = new THREE.Vector3();
  const gazeQ = new THREE.Quaternion();
  const gaze = (): StashXRGaze | null => {
    if (!lastPose) return null;
    const target = focusScreen ? { group: focusScreen.group, pic: focusScreen.gazePicture() } : player ? { group: player.group, pic: player.gazePicture() } : null;
    if (!target?.pic) return null;
    const { position: p, orientation: q } = lastPose.transform;
    target.group.updateWorldMatrix(true, false);
    gazeO.set(p.x, p.y, p.z);
    target.group.worldToLocal(gazeO);
    gazeQ.set(q.x, q.y, q.z, q.w);
    gazeD.set(0, 0, -1).applyQuaternion(gazeQ);
    target.group.getWorldQuaternion(gazeQ).invert();
    gazeD.applyQuaternion(gazeQ);
    // WebXR has no eye-gaze ray for sessions today: always the head's
    return { ...gazeOnPicture(gazeO, gazeD, target.pic), source: "head", at: lastPoseAt };
  };

  const frameStep = (t: number, frame?: XRFrame) => {
    if (!frame) return;
    // this frame's seconds, for the thumbstick zoom (capped: a stalled frame does not jump)
    const dtSec = lastT ? Math.min(0.1, (t - lastT) / 1000) : 0;
    if (lastT) frameMs = frameMs ? frameMs * 0.95 + (t - lastT) * 0.05 : t - lastT;
    lastT = t;
    const pose = frame.getViewerPose(refSpace);
    if (pose) {
      watchdog.posed();
      lastPose = pose;
      lastPoseAt = t;
      if (!placedFromPose) {
        placedFromPose = true;
        recenter();
      }
    }
    control.frame(frame, refSpace);

    if (focusScreen) {
      focusScreen.frame();
      // the page's own element carries the clock (not the mirror the screen may show)
      const page = focusScreen.pageElement();
      const sceneId = focusScreen.request.sceneId;
      control.setPlayback(page && sceneId ? { sceneId, video: page, source: "page" } : null);
    }
    layoutHuds();
    const focus = inFocus();

    const before = [...hovered];
    hovered.clear();
    let cardHover: CardHit | null = null;
    const testing = handView();
    handsRoot.visible = testing;
    let handsChanged = handsPending;
    pointers.forEach((p, i) => {
      if (!testing) return;
      const src = p.source;
      const xrHand = src?.hand;
      if (xrHand) dressHand(p.hand);
      const joints = Object.values(p.hand.joints);
      const pad = src?.gamepad;
      const pressed = pad ? pad.buttons.flatMap((b, k) => (b.pressed ? [k] : [])) : null;
      const hit = src && p.ctrl.visible ? hitFor(p) : null;
      handsChanged =
        handLog.sample(i, {
          source: src ? describeInputSource(src) : null,
          hand: !!xrHand,
          jointsTracked: xrHand && p.hand.visible ? joints.filter((j) => j?.visible).length : 0,
          jointsTotal: xrHand?.size ?? 0,
          pinchMm: xrHand && p.hand.visible ? pinchMm(p.hand) : null,
          buttonsPressed: pressed,
          buttonCount: pad?.buttons.length ?? 0,
          aim: !src ? "—" : !p.ctrl.visible ? "no ray pose" : targetText(hit),
        }) || handsChanged;
    });
    // the console redraws at most 10 times a second for live values (events redraw at once)
    handsPending = handsChanged;
    if (handsChanged && t - handsDrawn >= 100) {
      handsPending = false;
      handsDrawn = t;
      ui.refresh();
    }
    for (const p of pointers) {
      if (!p.source || !p.ctrl.visible) {
        p.cursor.visible = false;
        p.card = null;
        continue;
      }
      const hit = hitFor(p);
      // focus mode: the ray only while it points at a HUD
      p.ray.visible = p.source.targetRayMode === "tracked-pointer" && (!focus || !!hit);
      if (hit) {
        p.cursor.visible = true;
        p.cursor.position.copy(hit.point);
        p.cursor.lookAt(raycaster.ray.origin);
        p.ray.scale.z = Math.max(0.05, raycaster.ray.origin.distanceTo(hit.point));
      } else {
        p.cursor.visible = false;
        p.ray.scale.z = 6;
      }
      const card = hit?.card ?? null;
      if (hit?.widget !== p.hovered || card?.card !== p.card?.card) {
        if (hit?.widget || card) pulse(p.source);
      }
      p.hovered = hit?.widget;
      p.px = hit?.px;
      p.card = card;
      if (card) cardHover = card;
      if (p.hovered) hovered.add(p.hovered);
      const axes = focus ? undefined : p.source.gamepad?.axes;
      if (axes && player) {
        // playing: up brings the picture closer, down pushes it away
        const z = zoomAxis(axes);
        if (z) player.zoomBy(z * ZOOM_M_PER_SEC * dtSec);
      } else if (axes) {
        const step = pageStep(p.stick, axes);
        if (step) ui.page(step);
      }
    }
    if (before.length !== hovered.size || before.some((w) => !hovered.has(w))) dirty = true;
    if (!player && !focus) shelves.setHovered(cardHover);
    if (player) {
      player.group.position.z = player.zoomM() * arScale();
      player.frame();
      if (o.audio?.state === "running") {
        player.routeSound(o.audio);
        if (lastPose) player.updateSound(headInRig(lastPose), arScale());
      }
      if (playerChanged || Math.floor(player.video.currentTime || 0) !== ui.state.player?.timeSec) {
        playerChanged = false;
        ui.updatePlayer(playerView(player));
      }
    }
    if (syncShelves) {
      syncShelves = false;
      updateShelves();
    }

    if (dirty) {
      dirty = false;
      drawPanel(ctx, ui.widgets(), hovered, images, palette.ui);
      texture.needsUpdate = true;
    }
    const sec = t / 1000;
    shelves.update(sec, lastSec ? Math.min(0.1, sec - lastSec) : 0);
    lastSec = sec;
    world.update(sec);
    debugFrame(performance.now());
    renderer.render(scene, camera);
  };

  // --- lifecycle ----------------------------------------------------------
  let resolveEnded!: () => void;
  const ended = new Promise<void>((r) => (resolveEnded = r));
  const onInputs = () => updateFacts();
  session.addEventListener("inputsourceschange", onInputs);
  const teardown = () => {
    watchdog.cancel();
    offFocus();
    void stopPlayer().finally(() => void o.audio?.close().catch(() => undefined));
    stopFocusScreen();
    mediaLayer?.hide();
    session.removeEventListener("inputsourceschange", onInputs);
    lastQuery = ui.state.query;
    ui.dispose();
    control.setSession(null, null);
    renderer.setAnimationLoop(null);
    // after three's own sessionend handling
    setTimeout(() => {
      world.dispose();
      shelves.dispose();
      standGeo.dispose();
      standMat.dispose();
      panel.geometry.dispose();
      panelMat.dispose();
      texture.dispose();
      rayGeo.dispose();
      rayMat.dispose();
      cursorGeo.dispose();
      cursorMat.dispose();
      for (const v of hudViews.values()) {
        (v.mesh.material as THREE.Material).dispose();
        v.texture.dispose();
      }
      hudViews.clear();
      hudGeo.dispose();
      videoDebug.dispose();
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

  control.setScreen(screen);
  control.setGaze(gaze);
  control.setPalette(publicPalette(palette));
  control.setSession(session, refSpace);
  o.onFacts(facts);
  // a session for another plugin's video never shows the library
  if (!o.focusOnly) ui.start();
  syncHuds();
  syncFocus();
  stageRoom();
  setConsole(!o.focusOnly);
  o.source
    .previewSound()
    .then((on) => (shelves.preview.sound = on))
    .catch(() => {
      // unknown: previews stay muted
    });
  renderer.setAnimationLoop(loop);

  return { end: endSession, ended };
}
