// What the lazily loaded chunk (chunk.ts -> plugin/assets/webxr-three.js)
// hands the main bundle. The main bundle requests the XR session itself (it
// must happen inside the Enter VR click) and passes it in.
import type { StashXRControl } from "../contract.ts";
import type { WebXRSettings } from "../settings.ts";
import type { SceneSource } from "../stash/scenes.ts";
import type { CapabilityRow, SessionFacts } from "./capabilities.ts";

export type XRMode = "immersive-vr" | "immersive-ar";

export interface StartOptions {
  session: XRSession;
  /** what was requested; AR = passthrough: no hall, shelves closer */
  mode: XRMode;
  /**
   * started by window.stashXR.enter() for another plugin's video: focus mode
   * from the first frame, no library, and releasing the focus keeps it
   */
  focusOnly: boolean;
  settings: WebXRSettings;
  control: StashXRControl;
  source: SceneSource;
  /** the pre-session readout, appended to VR's XR info view */
  probeRows: CapabilityRow[];
  /**
   * Play / Resume / a marker. Called synchronously inside the XR select
   * event, so whatever needs user activation should happen right there; the
   * callee ends the session.
   */
  onPlay(sceneId: string, startSec: number): void;
  /** facts about the running session, whenever they change (for the readout) */
  onFacts(facts: SessionFacts): void;
  /** the app gave up (no viewer pose in time, a render error); the session is being ended */
  onFail(message: string): void;
}

export interface RunningApp {
  /** ends the session (if still running); resolves once torn down */
  end(): Promise<void>;
  /** resolves when the session has ended, for whatever reason */
  readonly ended: Promise<void>;
}

export interface WebXRChunk {
  startApp(o: StartOptions): Promise<RunningApp>;
}

/** the global the chunk assigns */
export const CHUNK_GLOBAL = "__stashWebxrThree";
