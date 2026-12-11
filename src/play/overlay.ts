// Two small page overlays around the hand-off, plain DOM (they appear while
// no plugin component may be mounted):
// - "Play fullscreen": when the browser refused fullscreen without a fresh
//   click (see handoff.ts).
// - "Back to VR": once the handed-off scene leaves fullscreen, one click
//   (a real user activation, which requestSession needs) re-enters VR where
//   the room was left.
// Each keeps clear of stash's toasts (avoid.ts).
import { avoidToasts } from "./avoid.ts";

const PLAY_ID = "webxr-play-overlay";
const BACK_ID = "webxr-back-pill";
const INVR_ID = "webxr-invr-bar";
const NOTICE_ID = "webxr-notice";

function remove(id: string): void {
  document.getElementById(id)?.remove();
}

export function showPlayButton(go: () => Promise<void>): void {
  remove(PLAY_ID);
  const wrap = document.createElement("div");
  wrap.id = PLAY_ID;
  wrap.className = "webxr-play-overlay";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "webxr-play-button";
  btn.textContent = "▶ Play fullscreen";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "webxr-play-close";
  close.textContent = "Not now";
  btn.addEventListener("click", () => {
    remove(PLAY_ID);
    go().catch((err) => console.error("[webxr] fullscreen failed", err));
  });
  close.addEventListener("click", () => remove(PLAY_ID));
  const box = document.createElement("div");
  box.className = "webxr-play-box";
  box.append(btn, close);
  wrap.append(box);
  document.body.appendChild(wrap);
  avoidToasts(box);
  btn.focus();
}

/** shows "Back to VR" when fullscreen ends (or right away when nothing is fullscreen) */
export function offerBackToVR(enter: () => void): void {
  remove(BACK_ID);
  const show = () => {
    remove(BACK_ID);
    const pill = document.createElement("div");
    pill.id = BACK_ID;
    pill.className = "webxr-back-pill";
    const back = document.createElement("button");
    back.type = "button";
    back.textContent = "Back to VR";
    back.addEventListener("click", () => {
      remove(BACK_ID);
      enter();
    });
    const x = document.createElement("button");
    x.type = "button";
    x.setAttribute("aria-label", "Dismiss");
    x.textContent = "×";
    x.addEventListener("click", () => remove(BACK_ID));
    pill.append(back, x);
    document.body.appendChild(pill);
    avoidToasts(pill);
  };
  if (!document.fullscreenElement) {
    show();
    return;
  }
  const onChange = () => {
    if (document.fullscreenElement) return;
    document.removeEventListener("fullscreenchange", onChange);
    show();
  };
  document.addEventListener("fullscreenchange", onChange);
}

/**
 * The page-side way out while a session runs: on a desktop browser (emulator,
 * PC VR runtime) the page stays visible, so a big Exit VR button is always
 * there. Returns remove.
 */
export function showInVrBar(exit: () => void): () => void {
  remove(INVR_ID);
  const bar = document.createElement("div");
  bar.id = INVR_ID;
  bar.className = "webxr-invr-bar";
  bar.setAttribute("role", "status");
  const label = document.createElement("span");
  label.textContent = "VR session running";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = "Exit VR (Esc)";
  btn.addEventListener("click", exit);
  bar.append(label, btn);
  document.body.appendChild(bar);
  avoidToasts(bar);
  return () => remove(INVR_ID);
}

/** a dismissible message on the page (why VR closed, ...) */
export function showNotice(text: string): void {
  remove(NOTICE_ID);
  const box = document.createElement("div");
  box.id = NOTICE_ID;
  box.className = "webxr-notice";
  box.setAttribute("role", "alert");
  const p = document.createElement("span");
  p.textContent = text;
  const x = document.createElement("button");
  x.type = "button";
  x.textContent = "OK";
  x.addEventListener("click", () => remove(NOTICE_ID));
  box.append(p, x);
  document.body.appendChild(box);
  avoidToasts(box);
}

export function clearOverlays(): void {
  remove(PLAY_ID);
  remove(BACK_ID);
  remove(NOTICE_ID);
}
