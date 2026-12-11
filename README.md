# WebXR

A **UI-only** [stash](https://github.com/stashapp/stash) plugin (v0.31.0) to
**browse stash inside an immersive WebXR session** on a headset browser. Made
for the Pico browser; any browser with WebXR `immersive-vr` should work.

- a calm room with one panel in front of you: your scenes as a grid of
  screenshots, **search**, **sort**, **performer / tag / rating filters**,
  **Continue watching** and **Recently played**,
- a **scene detail** view with cover, details, **Play**, **Resume** and the
  scene's **markers** (each starts playback there),
- pointing with the **controller ray** or a **hand pinch**,
- **Play** leaves VR and starts the scene in **stash's own player,
  fullscreen**, where the headset browser's native video player takes over
  and you pick side-by-side / 180° / 360° yourself,
- a small contract, `window.stashXR`, for other plugins (Skilltree's head
  gaze) to follow the session.

Nothing leaves the browser; no server-side component.

## Install

**From the Plugin Manager**: Settings › Plugins › Available Plugins › Add
Source, with the source URL

    https://rezreal.github.io/stash-webxr/index.yml

then install WebXR from that source.

**Manually**: copy `webxr.yml`, `webxr.js`, `webxr.css` and the `assets/`
folder (three.js and the immersive app) into a `webxr` folder in stash's
`plugins` directory and reload plugins.

**Stash must be served over HTTPS** (or opened as `localhost`): browsers hide
WebXR on plain-http pages. Then, on the headset, open stash and press **VR**
in the navbar.

The **VR** button only appears where an immersive VR session can start (a
headset browser, or a desktop browser with a VR runtime). Ordinary desktop
browsers don't show it. On a plain-http page it stays, and its dialog
explains the https requirement.

Build from source: `npm install`, then `npm run check` (type check, tests,
bundle) or `./build.sh` for the package source in `dist/`. Every push to
`main` tests, builds and publishes it to GitHub Pages
(`.github/workflows/release.yml`).

## Using it

| | |
|---|---|
| point | controller ray, or your hand's ray (hand tracking) |
| click | trigger, or pinch |
| back | grip / squeeze |
| previous / next page | thumbstick up / down (or left / right), one flick per page |
| panel lost behind you | **Re-centre** in the sidebar |
| leave | **Exit VR** in the sidebar, the headset's own system button, or on the page: the **Exit VR** bar or Escape |

**Play** (or **Resume**, or a marker) ends the VR session, opens the scene
page and makes the video fullscreen. Use the browser's video player to switch
to SBS / 180°. When you leave fullscreen, a **Back to VR** button on the page
takes you back to the panel where you left it (same shelf, filters, page).

## Settings

| Setting | Default | |
|---|---|---|
| Fullscreen on play | `video` | `video`: the bare `<video>` element (what headset browsers hand to their native VR player). `player`: stash's whole video.js player (controls and other plugins' overlays stay, but the browser may not offer its VR modes). `none`: open the scene page and play, no fullscreen. |
| Panel distance (m) | 2.2 | 1.2 – 5 |
| Scenes per page | 12 | 8, 12 or 16 (4 columns) |
| Spiral visuals on play | `sbs` | For audio-only scenes showing [Spiral Visualizer](https://github.com/rezreal/stash-spiral-visualizer) 0.4+: Play asks it for its visuals as a fullscreen video, `sbs` or `sbs180`. `off`: always use Fullscreen on play. |

## Design

Decisions, and why:

- **Everything in VR is drawn by the plugin.** An immersive session cannot
  show the page's DOM (`dom-overlay` is for AR on phones), so the panel is a
  2048 × 1152 canvas painted with the 2D canvas API and shown as a texture on
  a flat 2.2 m quad. Layout is a pure function from state to a list of
  widgets (rects with actions); the same list is painted and hit-tested.
  Text stays large (≥ 28 px on the canvas ≈ 0.8° at 2.2 m) because headset
  pixels are scarce. No `three-mesh-ui`: canvas text is simpler, has every
  glyph and needs no font atlas.
- **three.js, loaded lazily.** The immersive app and three.js are a separate
  bundle (`plugin/assets/webxr-three.js`, ~560 KB) loaded when the Enter VR
  dialog opens, so stash's normal pages only carry the small main bundle
  (~30 KB). The XR session itself is requested by the main bundle, first
  thing in the Enter VR click, because `requestSession` needs that user
  activation.
- **Flat panel, not curved.** At 2.2 m a curve buys little, and a flat panel
  makes `window.stashXR.screen()` exact for gaze intersection.
- **Paging, not scrolling.** A page of 8–16 tiles plus Previous / Next and a
  thumbstick flick is easier to aim at in VR than a scroll list, and keeps
  thumbnail loading bounded. Thumbnails are stash's scene screenshots.
- **A canvas keyboard for search** (letters, digits, a few symbols): there is
  no DOM text field to focus in an immersive session.
- **Filters** show the 24 performers and tags with the most scenes as
  toggles, plus minimum rating; everything chosen must match. Your full tag
  tree is better handled by searching.
- **Play hands off to stash's own player** rather than a bare `<video>` on
  the stream URL: Toy Sync, Skilltree and the spiral visualizer hook that
  player (video.js on the scene page), so they keep working, and stash keeps
  its resume time and play count. The plugin navigates to
  `/scenes/<id>?autoplay=true&t=<sec>` while still inside the XR select
  event, ends the session, waits for that scene's `<video>`, then requests
  fullscreen and plays (seeking through video.js if `t` was ignored). The
  native VR player (SBS / 180°) is the browser's, not ours: in-VR video
  rendering is out of scope for v1.
- **Fullscreen fallback.** `requestFullscreen()` needs user activation.
  Whether an XR `select` grants it, and whether it survives the session
  ending, differs between browsers. If it is refused, a large **Play
  fullscreen** button appears on the page: one more click.
- **Spiral Visualizer for audio scenes.** Its spiral is drawn over the
  player, and a headset's native player only shows the `<video>` itself. So
  when `window.stashSpiralViz` (version ≥ 2) reports it is showing for the
  scene, Play calls its `startVr({ stereo })`. That plays its visuals as a
  fullscreen video in SBS or SBS 180° while the scene's audio keeps playing.
  If it declines, or its video does not come up (no user activation left), you
  get the usual fullscreen or the **Play fullscreen** button.
- **Always a way out.** While a session runs, the page shows an **Exit VR**
  bar, and Escape or leaving the tab ends the session. These matter on desktop
  browsers with an emulator or PC VR runtime, where the page stays visible.
  If no head pose arrives within 6 s, or three frames in a row fail, the
  session is ended and the page says why. The XR session's own
  `visibilitychange` is not a reason: on the Pico it goes hidden while the
  system menu is open.
- **Where you left off.** The shelf, search, filters and page survive leaving
  VR for a scene, for the life of the tab.
- **Reference space** `local-floor` when granted (floor at y = 0), else
  `local` with the floor assumed 1.5 m below the starting head position. The
  panel is placed in front of the head on the first pose, a little below eye
  level.

Optional features requested: `local-floor`, `bounded-floor`, `hand-tracking`.
Not requested: `layers`. three.js would switch to `XRProjectionLayer` if it
were granted, and v1 does not need it. The readout still shows whether the
Layers API is exposed.

### XR capabilities readout

The Enter VR dialog's **XR capabilities** section lists what can be known
before a session: secure context, `navigator.xr`, `isSessionSupported` for
`immersive-vr` / `immersive-ar`, and whether `XRWebGLBinding` (layers),
`XRMediaBinding` (media layers), `XRHand`, `XRRay`, `XRLightProbe` are
exposed. **Last session** shows what the last session actually got (granted
features, reference space, render path, frame rate and supported rates, blend
and interaction mode, input sources with their profiles), saved in
localStorage. The same rows are in VR under **XR info**, live. **Copy
readout** puts it all on the clipboard.

## Contract for other plugins: `window.stashXR`

Published at plugin load and announced with the window event
`stashxr:ready` (`detail` = the object). Feature-detect it: check
`window.stashXR`, else listen for the event. This matches Skilltree's
README, section "Contract with stash-webxr".

```ts
interface Vec3 { x: number; y: number; z: number }

window.stashXR = {
  version: 1,
  session: XRSession | null,          // the running immersive session
  refSpace: XRReferenceSpace | null,  // "local-floor" when granted, else "local"
  // cb(current session) right away, then cb(session) on start and cb(null) on end;
  // returns unsubscribe
  onSession(cb: (s: XRSession | null) => void): () => void,
  // every XR animation frame, before rendering, same refSpace as screen(); returns unsubscribe
  onFrame(cb: (frame: XRFrame, refSpace: XRReferenceSpace) => void): () => void,
  // the main panel, a fresh object per call; null outside a session
  screen(): {
    origin: Vec3,   // CENTRE of the panel, metres, in refSpace
    right: Vec3,    // unit, along its width, left -> right
    up: Vec3,       // unit, along its height, bottom -> top
    widthM: number, // 2.2
    heightM: number,// 1.2375
    viewport: { width: 2048, height: 1152 }, // what the panel shows, px; (0,0) = top-left
  } | null,
  // eyeGaze?(frame, refSpace): XRPose | null  - optional seam, not provided (no WebXR eye-gaze API)
};
```

- The panel is flat and faces the viewer along `right × up`.
- It moves: placed on the first viewer pose and on **Re-centre**. Read
  `screen()` per frame.
- **The panel shows this plugin's own UI, not the stash page.** `viewport` is
  the panel canvas, so a gaze point maps to panel pixels, not DOM rects. The
  page itself is not visible during the session.
- The session ends when the user plays a scene; listeners get
  `onSession(null)`, then the browser's fullscreen video player takes over.
- Listener exceptions are caught and logged, never break the frame loop.

## Unverified on hardware

Written and tested without a headset (unit tests, a canvas harness for the
panel views). Not yet confirmed on the Pico browser:

- that the session starts with the requested optional features, and which
  of them the Pico grants (the readout will tell),
- controller rays, hand-tracking pinch as `select`, squeeze, thumbstick axes
  at `axes[2]/[3]` (xr-standard mapping), haptic pulses on hover,
- whether an XR `select` grants the user activation `requestFullscreen()`
  needs after the session ends, or the **Play fullscreen** fallback is always
  needed,
- that fullscreening the `<video>` element (setting `video`) is what makes
  the Pico browser offer its native SBS / 180° player, and whether `player`
  does too,
- stash honouring `?autoplay=true&t=` on the scene page (the plugin seeks
  itself if `t` was ignored),
- the `resume_time` and `play_count` scene filters behind Continue watching /
  Recently played, against stash v0.31's schema,
- text legibility and comfort at 2.2 m, and frame rate with 16 tiles.

## License

AGPL-3.0, like stash. three.js is MIT (`assets/three.LICENSE`).
