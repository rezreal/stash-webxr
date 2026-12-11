// Plugin entry: publishes window.stashXR (announced with "stashxr:ready")
// and the VR button in stash's navbar. three.js and the immersive app load
// lazily (src/xr/chunk.ts) when the Enter VR dialog opens.
import { READY_EVENT, installStashXR } from "./contract.ts";
import { enterForContract, setControl, supportsForContract } from "./launcher.ts";
import { registerNavButton } from "./nav/patch.tsx";

const control = installStashXR(window, (api) => new CustomEvent(READY_EVENT, { detail: api }));
setControl(control);
control.setHooks({ enter: enterForContract, supports: supportsForContract });
registerNavButton();
