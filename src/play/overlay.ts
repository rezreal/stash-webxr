// Page overlays around a session, plain DOM (they appear while no plugin
// component may be mounted): the "VR session running" bar with Exit VR, and
// a notice when VR closed on its own.

const INVR_ID = "webxr-invr-bar";
const NOTICE_ID = "webxr-notice";

function remove(id: string): void {
  document.getElementById(id)?.remove();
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
}

export function clearOverlays(): void {
  remove(NOTICE_ID);
}
