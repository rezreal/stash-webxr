// Thumbstick paging: one flick = one page. The xr-standard gamepad mapping
// puts the thumbstick on axes[2]/[3] (axes[0]/[1] are the touchpad, often
// absent); fall back to [0]/[1] for controllers with only one pair. Down or
// right = next page, up or left = previous. After a step the stick has to
// come back near the centre before it steps again.

export interface StickState {
  armed: boolean;
}

const FIRE = 0.7;
const REARM = 0.3;

export function pageStep(state: StickState, axes: readonly number[]): -1 | 0 | 1 {
  const x = axes.length >= 4 ? axes[2]! : axes[0] ?? 0;
  const y = axes.length >= 4 ? axes[3]! : axes[1] ?? 0;
  const v = Math.abs(y) >= Math.abs(x) ? y : x;
  if (!Number.isFinite(v)) return 0;
  if (!state.armed) {
    if (Math.abs(v) < REARM) state.armed = true;
    return 0;
  }
  if (Math.abs(v) < FIRE) return 0;
  state.armed = false;
  return v > 0 ? 1 : -1;
}
