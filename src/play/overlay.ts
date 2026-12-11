// Two small page overlays around the hand-off, plain DOM (they appear while
// no plugin component may be mounted):
// - "Play fullscreen": when the browser refused fullscreen without a fresh
//   click (see handoff.ts).
// - "Back to VR": once the handed-off scene leaves fullscreen, one click
//   (a real user activation, which requestSession needs) re-enters VR where
//   the grid was left.

const PLAY_ID = "webxr-play-overlay";
const BACK_ID = "webxr-back-pill";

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
  wrap.append(btn, close);
  document.body.appendChild(wrap);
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

export function clearOverlays(): void {
  remove(PLAY_ID);
  remove(BACK_ID);
}
