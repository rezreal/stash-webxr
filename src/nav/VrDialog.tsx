// The Enter VR dialog: the Enter VR button (requestSession must run inside
// that click), a short how-to, and the XR capabilities readout - what this
// browser exposes now, plus what the last session was actually granted -
// since what the Pico browser supports is not verified yet. Copy puts the
// readout on the clipboard for bug reports.
import { enterVR, onVrChange, vrActive } from "../launcher.ts";
import type { WebXRSettings } from "../settings.ts";
import {
  factsRows,
  loadFacts,
  probeCapabilities,
  rowsText,
  type CapabilityRow,
  type Probe,
} from "../xr/capabilities.ts";
import { loadChunk } from "../xr/loader.ts";

function Rows({ rows }: { rows: CapabilityRow[] }) {
  return (
    <table className="webxr-caps">
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            <th scope="row">{r.label.trim()}</th>
            <td className={r.ok === true ? "webxr-ok" : r.ok === false ? "webxr-bad" : undefined}>{r.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function VrDialog({ settings, onClose }: { settings: WebXRSettings; onClose: () => void }) {
  const [probe, setProbe] = React.useState<Probe | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [, force] = React.useReducer((n: number) => n + 1, 0);
  const dialog = React.useRef<HTMLDivElement | null>(null);
  const facts = React.useMemo(() => loadFacts(globalThis.localStorage), [probe]);

  React.useEffect(() => {
    let alive = true;
    probeCapabilities({
      isSecureContext: window.isSecureContext,
      userAgent: navigator.userAgent,
      xr: navigator.xr,
      scope: globalThis as unknown as Record<string, unknown>,
    }).then((p) => alive && setProbe(p));
    // warm the three.js chunk so Enter VR does not wait for it
    loadChunk().catch((err) => alive && setError(err instanceof Error ? err.message : String(err)));
    const off = onVrChange(force);
    dialog.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      off();
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const busy = vrActive();
  const enter = (mode: "immersive-vr" | "immersive-ar") => {
    setError(null);
    enterVR(settings, probe?.rows ?? [], mode)
      .then(onClose)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  };
  const lastRows = facts ? factsRows(facts) : [];
  const copy = () => {
    const text = [rowsText(probe?.rows ?? []), facts ? `\nLast session\n${rowsText(lastRows)}` : ""].join("");
    navigator.clipboard?.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  return (
    <div className="webxr-backdrop" onClick={onClose}>
      <div
        className="webxr-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="webxr-dialog-title"
        tabIndex={-1}
        ref={dialog}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="webxr-dialog-head">
          <h2 id="webxr-dialog-title">Stash in VR</h2>
          <button type="button" className="webxr-close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="webxr-enter-row">
          {(!probe?.canEnterAR || probe.canEnter) && (
            <button type="button" className="webxr-enter" disabled={!probe?.canEnter || busy} onClick={() => enter("immersive-vr")}>
              {busy ? "In VR…" : "Enter VR"}
            </button>
          )}
          {probe?.canEnterAR && (
            <button
              type="button"
              className="webxr-enter webxr-enter-ar"
              disabled={busy}
              title="Passthrough: the shelves and console in your own room"
              onClick={() => enter("immersive-ar")}
            >
              {busy ? "In AR…" : "Enter AR"}
            </button>
          )}
        </div>
        {probe && probe.reason && <p className="webxr-bad">{probe.reason}</p>}
        {!probe && <p className="webxr-muted">Checking what this browser supports…</p>}
        {error && <p className="webxr-bad">{error}</p>}

        <ul className="webxr-help">
          <li>Point with the controller ray or your hand; trigger or pinch clicks.</li>
          <li>Grip (squeeze) goes back. Thumbstick up / down turns pages.</li>
          <li>Re-centre turns the room to where you are looking.</li>
          {probe?.canEnterAR && <li>Enter AR shows the shelves and console in your own room (passthrough), a little closer.</li>}
          {settings.player === "vr" ? (
            <li>
              Play plays the scene right there: on a screen, or around you for 180° / 360° (View on the console
              switches). Grip hides the console while it plays.
            </li>
          ) : (
            <li>
              Play leaves VR and opens the scene fullscreen; switch to side-by-side or 180° in the headset browser's
              video player. "Back to VR" on the page returns to where you were.
            </li>
          )}
        </ul>

        <details className="webxr-details" open={!!probe && !probe.canEnter}>
          <summary>XR capabilities</summary>
          {probe && <Rows rows={probe.rows} />}
          <h3>Last session</h3>
          {facts ? <Rows rows={lastRows} /> : <p className="webxr-muted">None yet: granted features are only known once a session runs.</p>}
          <button type="button" className="webxr-copy" onClick={copy}>
            {copied ? "Copied" : "Copy readout"}
          </button>
        </details>
      </div>
    </div>
  );
}
