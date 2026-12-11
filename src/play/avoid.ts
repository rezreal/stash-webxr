// Keeps this plugin's page pieces (the Enter VR dialog, the Exit VR bar, the
// notice, Play fullscreen, Back to VR) clear of stash's toasts, such as
// "error connecting handy": neither covers the other. The piece is moved
// with the CSS `translate` property (it composes with any `transform`
// already in its CSS): below a toast in the top half of the screen, above
// one in the bottom half. Re-measured whenever the page's DOM changes (toasts
// come and go) and on resize.

export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** stash's toasts: react-bootstrap's Toast inside stash's .toast-container */
export const TOAST_SELECTOR = ".toast-container .toast, .toast";

const GAP = 8;

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/**
 * How far to move `el` (its unshifted box) vertically so it overlaps none of
 * `toasts`. 0 when it already doesn't. Stays within the viewport when it can.
 */
export function avoidShift(el: Box, toasts: Box[], viewportH: number): number {
  const visible = toasts.filter((t) => t.bottom > t.top && t.right > t.left);
  let dy = 0;
  // each step clears one toast; a stack of toasts takes a few
  for (let i = 0; i <= visible.length; i++) {
    const at = { ...el, top: el.top + dy, bottom: el.bottom + dy };
    const hit = visible.find((t) => overlaps(at, t));
    if (!hit) return dy;
    const toastInTopHalf = (hit.top + hit.bottom) / 2 < viewportH / 2;
    dy = toastInTopHalf ? hit.bottom + GAP - el.top : hit.top - GAP - el.bottom;
  }
  // could not clear them all: at least keep it on screen
  return Math.max(-el.top, Math.min(viewportH - el.bottom, dy));
}

function box(r: DOMRect, minusDy = 0): Box {
  return { top: r.top - minusDy, bottom: r.bottom - minusDy, left: r.left, right: r.right };
}

/** moves `el` out of the toasts' way for as long as it is in the page; returns stop */
export function avoidToasts(el: HTMLElement, doc: Document = document): () => void {
  const win = doc.defaultView;
  if (!win || typeof win.MutationObserver === "undefined") return () => {};
  let applied = 0;
  let frame = 0;
  const measure = () => {
    frame = 0;
    if (!el.isConnected) return stop();
    const toasts = [...doc.querySelectorAll(TOAST_SELECTOR)].filter((t) => !el.contains(t)).map((t) => box(t.getBoundingClientRect()));
    const dy = Math.round(avoidShift(box(el.getBoundingClientRect(), applied), toasts, win.innerHeight));
    if (dy === applied) return;
    applied = dy;
    el.style.translate = dy ? `0 ${dy}px` : "";
  };
  const schedule = () => {
    if (!frame) frame = win.requestAnimationFrame(measure);
  };
  const mo = new win.MutationObserver(schedule);
  // toasts are added and removed, and fade in / out by class
  mo.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  win.addEventListener("resize", schedule);
  // toasts slide in: measure again once their transition settled
  const settle = win.setInterval(schedule, 500);
  function stop(): void {
    mo.disconnect();
    win!.removeEventListener("resize", schedule);
    win!.clearInterval(settle);
    if (frame) win!.cancelAnimationFrame(frame);
  }
  schedule();
  return stop;
}
