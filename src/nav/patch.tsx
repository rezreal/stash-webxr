// Puts the VR button into stash's navbar (MainNavBar.UtilityItems, like Toy
// Sync's device menu), before whatever is already there. The after-fn runs
// in stash's render: it only returns elements. The button component also
// hands stash's router history to the launcher, so Play can navigate to the
// scene without a page reload.
import { setHistory, setSettings } from "../launcher.ts";
import { parseSettings } from "../settings.ts";
import { pluginApi, usePluginSettings } from "../ui/pluginApi.ts";
import { VrDialog } from "./VrDialog.tsx";
import { navButtonVisible } from "../xr/capabilities.ts";

function HeadsetIcon() {
  return (
    <svg className="webxr-nav-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path
        d="M3 8.5A2.5 2.5 0 0 1 5.5 6h13A2.5 2.5 0 0 1 21 8.5v6a2.5 2.5 0 0 1-2.5 2.5h-3l-1.8-2.4a2 2 0 0 0-3.4 0L8.5 17h-3A2.5 2.5 0 0 1 3 14.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function VrNavButton() {
  const history = pluginApi().libraries.ReactRouterDOM.useHistory();
  const settings = parseSettings(usePluginSettings());
  const [open, setOpen] = React.useState(false);
  const [visible, setVisible] = React.useState(false);
  // stashXR.enter() sessions start from other plugins' pages: they use these
  setSettings(settings);
  React.useEffect(() => {
    setHistory(history);
  }, [history]);
  React.useEffect(() => {
    let alive = true;
    navButtonVisible({ isSecureContext: window.isSecureContext, xr: navigator.xr, scope: {} }).then((v) => alive && setVisible(v));
    return () => {
      alive = false;
    };
  }, []);
  if (!visible) return null;
  return (
    <>
      <button
        type="button"
        className="btn nav-utility webxr-nav"
        title="Browse stash in VR"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <HeadsetIcon />
        <span className="webxr-nav-label">VR</span>
      </button>
      {open && <VrDialog settings={settings} onClose={() => setOpen(false)} />}
    </>
  );
}

let registered = false;

export function registerNavButton(): void {
  if (registered) return;
  registered = true;
  const api = pluginApi();
  if (typeof api.patch?.after !== "function") return;
  api.patch.after("MainNavBar.UtilityItems", (...args: unknown[]) => (
    <>
      <VrNavButton key="webxr-nav" />
      {args[args.length - 1]}
    </>
  ));
}
