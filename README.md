# WebXR

A **UI-only** [stash](https://github.com/stashapp/stash) plugin (v0.31.0) to
**browse stash inside an immersive WebXR session** on a headset browser. Made
for the Pico browser; any browser with WebXR `immersive-vr` should work.

- a **library room** in the colors of your stash theme (with stash's dark
  default a dim hall lit by its blue accent; or, as a setting, the pale
  clinical hall): a round room
  with a curved wall of shelves in front of you holding your scenes as cover
  cards, 72 per page. Point at a cover to see its title and play its
  **preview** (stash's generated preview clip; with sound when stash's
  *sound on preview* setting is on). Click it and it lifts off the shelf
  and floats beside you,
- a **console** at desk height. Its menu picks what the shelves show:
  **Library**, **Continue watching**, **Recently played** or
  **Performers**. It also has **search**, **sort**, **performer / tag /
  rating filters** and paging,
- **Performers** on the shelves: their portraits (cut to head and
  shoulders), name and scene count when you point at one, searchable by
  name, sortable (most scenes, name, rating, added, random), with a
  **Favourites** switch. Click one and the shelves show the library
  filtered to them,
- a **scene detail** view on the console with cover, details, **Play**,
  **Resume** and the scene's **markers** (each starts playback there); its
  performers are buttons to their scenes,
- pointing with the **controller ray** or a **hand pinch**,
- **Play** plays the scene **inside VR**: on a big screen in the room, in
  3D side by side, or around you for **180° / 360°** (guessed from the file
  name, tags and frame, switchable per scene). The console becomes the
  remote: play / pause, seek bar with the markers, ±10 s, volume, Back to
  the library. Resume time and play count are saved like stash's own
  player does. (Until 0.9 Play could instead hand off to the headset
  browser's own fullscreen player; that player cannot be told a scene's
  projection, remembers nothing and cannot show passthrough videos, so it
  is gone),
- a small contract, `window.stashXR`, for other plugins to follow the
  session: Skilltree's head gaze, and anything that follows what plays (for
  example Toy Sync driving toys from the scene's funscript) with
  `playback()`, and shows its own panel in VR with `hud()`.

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

The **VR** button only appears where an immersive VR or AR session can
start (a headset browser, or a desktop browser with a VR runtime). Ordinary desktop
browsers don't show it. On a plain-http page it stays, and its dialog
explains the https requirement.

**AR (passthrough).** Where the browser supports `immersive-ar`, the dialog
also offers **Enter AR**. You get the same shelves, previews and console,
but in your own room: no hall, and the shelves stand at 1.8 m instead
of 3 m so they fit inside real walls. They are scaled about your eyes, so
they look exactly as large as in VR. Everything else (pointing, paging, Play,
`window.stashXR`) works the same.

On such a browser **Enter VR** starts an AR session too, drawing the hall
over everything, so **Passthrough** in the console's sidebar switches
between the hall and your room at any time, without leaving the session.
While a scene plays, the player's own **Passthrough** button does the same
for that scene and keeps the choice with it (below). If the browser refuses
the AR session, Enter VR starts a plain VR session, without the switch.

Build from source: `npm install`, then `npm run check` (type check, tests,
bundle) or `./build.sh` for the package source in `dist/`. Every push to
`main` tests, builds and publishes it to GitHub Pages
(`.github/workflows/release.yml`).

## Using it

| | |
|---|---|
| point | controller ray, or your hand's ray (hand tracking); resting on a cover plays its preview |
| click | trigger, or pinch: on a cover to pick it up, on a performer to see their scenes, on a console button to press it |
| back | grip / squeeze (puts the picked cover back) |
| previous / next page | thumbstick up / down (or left / right), one flick per page, or the console's buttons |
| zoom (while a scene plays) | thumbstick up brings the picture closer, down pushes it away, the further you tilt the faster |
| room turned wrong | **Re-centre** on the console turns the room to where you are looking |
| leave | **Exit VR** in the sidebar, the headset's own system button, or on the page: the **Exit VR** bar or Escape |

**Play** (or **Resume**, or a marker) starts the scene in VR. The shelves
go away and the hall dims; a flat scene plays on a 3.2 m screen ahead of
you, above the console, and a 180° / 360° scene surrounds you (the hall is
hidden then). The console shows the controls:

| | |
|---|---|
| **◀ Library** | stop and go back to the scene's details (resume time saved) |
| **▶ Play / ❚❚ Pause**, **−10 s / +10 s** | |
| seek bar | click where to go; the ticks are the scene's markers |
| markers | the buttons under the controls jump there |
| **Mute** / volume bar | the volume is kept for next time |
| **View** | cycles Flat 2D, Flat 3D (SBS), 180° 3D (SBS), Fisheye 3D (SBS), 180° 2D, 360° 2D, 360° 3D (top/bottom); "auto" marks the guess, any other choice is kept with the scene in stash (its `webxr_view` custom field), so every headset shows it that way |
| **Lens** | (fisheye only) 180°, 190°, 200° or 220°: the fisheye lens's field of view. Guessed from the file name (`_FISHEYE` 180°, `_FISHEYE190` / `_RF52` 190°, `_MKX200` 200°, `_MKX220` / `_VRCA220` 220°, else 190°) and kept with the scene when changed |
| **Passthrough** | (AR-capable sessions only) this scene in your room or in the hall; kept with the scene like View, so it plays that way next time. Until changed, a scene follows the room's switch |
| **Cut-out** | Off, **Alpha mask** or **Chroma key**: the background of a passthrough video is cut out, so the performers stand in the hall (VR) or in your room (passthrough on). Kept with the scene. Fisheye files with `_alpha` in the name (or an `alpha` tag) are guessed as alpha masks and play with passthrough on until you choose otherwise |
| **Tune key** | (chroma key) the screen's color (green, deep green, blue) and sliders for similarity, smoothness and spill, in place of the markers; kept with the scene |
| **Sound: Spatial / Original** | Spatial (the default): the sound stays with the scene. Turn away from a 180° scene and it comes from where the scene is, from behind when you face away (a little quieter and slightly muffled, the cue for "behind"); Re-centre moves it with the picture; a flat screen's sound comes from the screen and gets quieter as you walk away from it. Original: the sound as recorded, turning with your head. Kept with the scene (only Original is stored) |
| **Zoom … · reset** | shows while the picture is zoomed (thumbstick up / down): back to its usual distance. A flat screen comes from 3.4 m to as close as 0.8 m or goes back to 9.4 m; a 180° / fisheye / 360° sphere's centre moves, so straight ahead comes from 12 m to as close as 3 m (or 18 m), and what is ahead grows. Kept with the scene |
| **Hide console** | or grip (squeeze); any click or grip brings it back (a click on another plugin's HUD stays that HUD's) |

If the browser refuses sound without a click, the scene starts muted and
the console says to press **Unmute**. When another plugin slows the video
down (Toy Sync's edging does), the console shows the speed next to the
state, e.g. `Playing · 0.5×`.

Other plugins' panels (`stashXR.hud()`, below) stand to the right of the
console while a scene plays, about 50° to the right and 1.4 m away; point
and click on them like on the console.

## Settings

| Setting | Default | |
|---|---|---|
| Video debug readout | off | On: a small readout 40° to the left (2 m away, eye height) whenever a video plays in VR / AR: the `<video>`'s readyState, network state and error, whether `currentTime` moves, frame size, texture uploads and decoded frames per second, an 8 × 8 pixel probe, where its `src` points, page / session visibility, the last frame-loop error, and the **picture watch**'s diagnosis and the fallback it took (below). It also shows on its own, with the setting off, while the picture has been missing for 3 s or a fallback is in use (and the same text goes to the console as `[webxr] video problem` / `[webxr] picture: …`). |
| Colors in VR / AR | `theme` | `theme`: the console, the shelves and the hall take their colors from stash's theme as the page shows it when you enter VR, so a theme plugin counts too. Text colors are lifted where the theme's own would be hard to read in a headset. `clinical`: the pale white hall with a cyan accent of earlier versions. |

## Design

Decisions, and why:

- **A room, not a floating window.** Browsing is spatial: covers sit on a
  curved wall of shelves 3 m ahead (18 × 4, about 140° wide), so you turn
  your head to look rather than scroll. One list at a time fills it; the
  console menu switches between the library, Continue watching and Recently
  played, and search and filters narrow whichever is shown. A list shorter
  than a row stands in the middle.
- **AR is the same room without the hall.** An `immersive-ar` session (or
  any session whose `environmentBlendMode` isn't `opaque`) renders on a
  transparent canvas with only the lights of the hall kept, and scales the
  shelves to 60 % about the eyes. The picked cover and the console keep
  their VR distance and size.
- **Previews on hover.** Pointing at a cover for a moment plays stash's
  preview clip on it, like stash's scene wall. One video for the whole
  room; sound follows stash's *sound on preview* setting (muted if the
  browser refuses sound without a click). Scenes without generated previews
  keep their still cover.
- **The hall wears the stash theme.** When the session starts, a few
  invisible elements with stash's own classes (`.card`, `.btn-primary`,
  `.btn-secondary`, a link, `.text-muted`, `.text-danger`) are measured with
  `getComputedStyle`, so whatever theme the page shows is read, CSS
  variables or not. The console's surfaces come from the card and buttons,
  the hall is mixed from the page background (a step darker on a dark
  theme, lighter on a light one) and the accent lights its lines. Every
  text color is pushed until it reads on what it sits on (7:1 for body
  text, 4.5:1 for the rest): stash's own danger red on its cards is only
  2.4:1, too faint in a headset. A page that can't be read falls back to
  the clinical palette.
- **A hall with some atmosphere, cheaply.** Paneled walls, darker below and
  lighter above; light seams with a soft halo between some panels; a cove
  of light under the ceiling and a ring light with a halo; a glowing skirt
  where wall meets floor; a floor with a pool of light, rings and a scale
  of ticks; the lit platform; motes of light drifting in the air. The hall
  is unlit (its shading painted into canvas textures once), glows are
  additive quads, about 15 draw calls, no shadows or post-processing, so it
  stays cheap on a standalone headset's GPU. It dims like a cinema while a
  scene plays on the flat screen. In AR none of it is drawn; the console
  and shelves keep the theme's colors over the passthrough.
- **Covers in one draw call.** All 72 cover cards are one instanced mesh
  over a single 2048² atlas texture (256 × 144 per cover). Screenshots are
  fetched four at a time, decoded with `createImageBitmap`, drawn
  cover-cropped into their cell and released, and the texture is re-uploaded
  at most four times a second. A picked cover is then reloaded at full size.
- **The console is drawn by the plugin.** An immersive session cannot show
  the page's DOM (`dom-overlay` is for AR on phones), so the console is a
  2048 × 1152 canvas painted with the 2D canvas API and shown as a texture on
  a 1.2 m quad, tilted back like a desk screen, about 1 m away and 50 cm
  below your eyes, under the lowest shelf row. Layout is a pure function from state to a list of
  widgets (rects with actions); the same list is painted and hit-tested.
  No `three-mesh-ui`: canvas text is simpler, has every glyph and needs no
  font atlas.
- **three.js, loaded lazily.** The immersive app and three.js are a separate
  bundle (`plugin/assets/webxr-three.js`, ~560 KB) loaded when the Enter VR
  dialog opens, so stash's normal pages only carry the small main bundle
  (~30 KB). The XR session itself is requested by the main bundle, first
  thing in the Enter VR click, because `requestSession` needs that user
  activation.
- **Paging, not scrolling.** A page fills the shelves (72 covers).
  A thumbstick flick turns the page and the covers arrive in a wave. That is
  easier than scrolling in VR and keeps thumbnail loading bounded. Covers are
  stash's scene screenshots.
- **A canvas keyboard for search** (letters, digits, a few symbols): there is
  no DOM text field to focus in an immersive session.
- **Filters** show the 24 performers and tags with the most scenes as
  toggles, plus minimum rating; everything chosen must match. Your full tag
  tree is better handled by searching.
- **Play in VR by default.** A `<video>` of stash's stream
  (`paths.stream`, same origin, stash's session cookie) on a
  `THREE.VideoTexture`, so the XR session keeps running while the scene
  plays: Skilltree's head gaze follows the video screen through
  `window.stashXR`. Flat scenes get a screen 3.4 m ahead (3.2 m wide at
  most), lifted so the console does not cover its lower edge; 180° / 360°
  scenes an inside-out sphere of 12 m radius around your eyes; fisheye
  scenes a cap of that sphere as wide as the lens (up to 110° from straight
  ahead for 220°), each vertex sampling where an equidistant lens put that
  direction in the eye's circle. Stereo uses
  three.js's per-eye layers (left eye layer 1, right eye layer 2), each eye
  sampling its half of the frame (SBS: left | right, top/bottom: left on
  top). The guess: a file name or tag saying fisheye (or MKX200, RF52 ...)
  / 180 / 360 / LR / TB / mono decides; otherwise a 2:1 frame is 180° SBS, 3:1 and wider flat SBS,
  and a VR tag on a square frame 360° top/bottom. If the direct stream will
  not play (a codec the headset lacks), stash's MP4 transcode is tried once;
  seeking in a transcode may not work. No XR media layers (`layers` is not
  requested): a plain texture is simpler and works with the console's
  pointer rays.
- **Spatial sound** (`src/play/spatialAudio.ts`). The video element's sound
  goes through Web Audio: split into its two channels, each panned to your
  ears by its direction from where you face, merged back. A sphere's
  channels sit at its front 30° left and right of the centre (directions
  only: leaning in or zooming does not change them); a flat screen's at its
  edges, seen from where your head is, quieter beyond its usual distance.
  Facing the front gives back the untouched stereo track; behind you a
  channel drops to half and loses a little treble: past your side a gentle
  lowpass (no resonance) per channel glides from 20 kHz down to 7 kHz
  straight behind, as the ear's own shape muffles what comes from behind,
  the cue that tells behind from ahead; ahead and to the sides nothing is
  filtered. Directions are measured against the rig, so Re-centre moves the
  sound with the picture, and any turn (past 180°, several times round)
  counts only by where you face now. Plain equal-power panning, no HRTF: much VR audio
  is binaural and already carries its own "ahead" cues, a second filter
  would colour it. The audio context is made in the Enter VR click (the
  browser's rule for sound) and woken by a controller's select if held
  back; until it runs, and for a scene set to Original from the start, the
  element plays its sound itself. An element routed once stays routed (Web
  Audio's rule), so Original during playback is the same graph set to pass
  the channels straight through.
- **Passthrough videos.** VR studios deliver them two ways, and neither
  has a real alpha channel (an ordinary opaque MP4):
  - *alpha packed* (DeoVR, HereSphere, SLR; `_alpha` in the name, fisheye
    only): each eye's matte, red on black, is its fisheye picture at 40 %
    (0.2 of the frame's width, 0.4 of its height), painted into the empty
    corners around the circles: the left eye's centred on the middle of the
    top edge, the right eye's on the frame's corner, both wrapping around
    the edges. A shader on the picture reads it there (sRGB red,
    smoothstep 0.08..0.92) and drops what lies outside the lens's circle.
    The layout is the one two independent open-source implementations (a
    packer and a player) agree on; DeoVR only shows it as a diagram.
  - *chroma key* (green or blue screen): the key color is removed by its
    distance in CbCr, so brightness does not matter, with a soft edge and
    spill suppression (the screen's tint desaturated at the edges).
  Either cuts wherever the scene plays: with passthrough your room shows
  around the performers, in VR the hall does. For that the cut-out video
  is drawn right after the hall and over it, whatever the depth (the 12 m
  sphere lies outside the 4.2 m hall, whose walls and floor would hide it),
  with the hall dimmed less and its glows hidden; the console and
  everything else still come after it. Not handled: SLR's newer two-layer masks (a second layer in blue)
  and their "AI passthrough", whose delivery is undocumented.
- **Saving progress like stash's player.** Every 10 s of playing, and on
  pause and stop, `sceneSaveActivity` gets the resume time and the time
  played since the last save; once the played share reaches stash's
  *minimum play percent*, one `sceneAddPlay`. Reaching the end saves resume
  0. stash's *track activity* switched off means nothing is saved. Both
  settings are read from stash's UI config.
- **Always a way out.** While a session runs, the page shows an **Exit VR**
  bar, and Escape or leaving the tab ends the session. These matter on desktop
  browsers with an emulator or PC VR runtime, where the page stays visible.
  If no head pose arrives within 6 s, or three frames in a row fail, the
  session is ended and the page says why. The XR session's own
  `visibilitychange` is not a reason: on the Pico it goes hidden while the
  system menu is open.
- **Where you left off.** Search, filters and page survive leaving VR for a
  scene, for the life of the tab.
- **Reference space** `local-floor` when granted (floor at y = 0), else
  `local` with the floor assumed 1.5 m below the starting head position. The
  room is centred under your head and turned to your heading on the first
  pose and on **Re-centre**. Shelf and console heights follow your eye
  height, so it works sitting or standing.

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

### Hand test

**Hand test** in the console's sidebar checks controllers and hand tracking
in the headset. For each input source (two slots) it shows:

- the source: handedness, target ray mode, `hand`, profile,
- for a hand, how many of its joints are tracked, and the thumb-tip to
  index-tip distance (under 2 cm reads as PINCHED),
- whether select and squeeze are held, and how often each fired,
- the gamepad's buttons, if the source has one,
- what its ray is aiming at.

A log below lists every `connected`, `disconnected`, `selectstart`,
`select`, `selectend`, `squeezestart`, `squeeze` and `squeezeend` with the
time and what the ray hit. In the room every tracked joint shows as a dot
(the thumb and index tips in red). A marker shows where the last select
pointed: green on a hit, red 1.5 m along the ray on a miss. If a hand is
pinched but no `selectstart` arrived, the view says so in red, because then
the browser is not reporting the pinch. On this view squeeze does not go
back and a pinch on a cover only logs it. Console buttons still work.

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
  // the console panel, or the video screen while a scene plays (below);
  // a fresh object per call; null outside a session
  screen(): {
    origin: Vec3,   // CENTRE of the panel, metres, in refSpace
    right: Vec3,    // unit, along its width, left -> right
    up: Vec3,       // unit, along its height, bottom -> top (console: tilted back, not vertical)
    widthM: number, // console 1.2
    heightM: number,// console 0.675
    viewport: { width: number, height: number }, // what the panel shows, px; (0,0) = top-left; console 2048 x 1152
    content: "console" | "video",                // since 0.6.0
    frameRect?: { x, y, width, height },         // content "video": the video frame px the viewport shows
  } | null,
  // eyeGaze?(frame, refSpace): XRPose | null  - optional seam, not provided (no WebXR eye-gaze API)

  // since 0.6.0, focus mode for another plugin's video (all optional, feature-detect each):
  // request a session from a click on your page; false if refused / unsupported / not WebXR
  enter?(opts?: { mode?: "vr" | "ar" }): Promise<boolean>,
  // what isSessionSupported() says, for button labels
  supports?(): Promise<{ vr: boolean, ar: boolean }>,
  // show the PAGE's <video> alone (now, or once a session starts); returns release()
  focusVideo?(opts: { video: () => HTMLVideoElement | null, sceneId: string }): () => void,
  // a canvas of yours as a quad under the video screen
  hud?(canvas: HTMLCanvasElement, opts?: { placement?: "below", widthM?: number /* 1.6 */ }): {
    update(): void,                                        // re-upload the canvas
    onSelect(cb: (x: number, y: number) => void): () => void, // trigger / pinch, canvas px
    remove(): void,
  },

  // since 0.7.0, what plays in the session (optional, feature-detect each):
  // a fresh object per call; null when nothing plays or outside a session
  playback?(): { sceneId: string, video: HTMLVideoElement, source: "library" | "page" } | null,
  // cb(playback()) right away, then on every change; returns unsubscribe
  onPlayback?(cb: (p: { sceneId, video, source } | null) => void): () => void,

  // since 0.8.0 (optional): the session's console colors, "#rrggbb", text
  // colors already readable on surface; a fresh object per call, null outside a session
  palette?(): { source: "theme" | "clinical", dark: boolean, surface: string, surfaceAlt: string,
                edge: string, text: string, muted: string, primary: string, onPrimary: string,
                accent: string, error: string } | null,
  // since 0.12.0 (optional): where the viewer looks on the video picture; poll per frame
  gaze?(): { x: number, y: number, outsideDeg: number, source: "head" | "eyes", at: number } | null,
};
```

- The panel is flat and faces the viewer along `right × up`. Since 0.2.0 it
  is the console: 1.2 m wide, about 1 m ahead and 0.5 m below the eyes,
  tilted back about 18°, so `up` has a horizontal part. Use the vectors and
  don't assume an upright panel.
- It moves: placed on the first viewer pose and on **Re-centre**. Read
  `screen()` per frame.
- **The panel shows this plugin's own UI, not the stash page.** `viewport` is
  the console canvas (or the video while playing), so a gaze point maps to
  console or video pixels, not DOM rects.
  The cover shelves around the room are not part of `screen()`. The page
  itself is not visible during the session.
- **While the in-VR player plays a scene** (Play = `vr`, the default) the
  session stays up, `onFrame` keeps firing every frame, and `screen()`
  describes the **video screen** instead of the console:
  - flat (2D or SBS 3D): the screen itself, upright and facing you: centre
    3.4 m ahead of the eyes along the room's forward direction and 0.4 m
    above eye height, `right` horizontal, `up` = (0, 1, 0), `widthM` 3.2
    (less for frames narrower than 1.6:1), `heightM` = width / aspect
    (at most 2.0), `viewport` = **one eye's picture in video px**
    (1920 × 1080 for a 1080p file, 1920 × 1080 for a 3840 × 1080 SBS file).
    Gaze maps 1:1 onto video pixels.
    In AR (passthrough) everything is scaled by 0.6 about the eyes, like the
    shelves: 2.04 m ahead, 0.24 m up, 1.92 m wide; same apparent size.
  - 180° / 360° (a sphere around the eyes): a stand-in plane tangent to the
    sphere straight ahead (12 m away, at eye height, upright), 24 × 24 m,
    which spans ±45° (7.2 m away, 14.4 m square in AR); `viewport` = the part of one eye's picture inside
    those 90° × 90° (a 5760 × 2880 180° SBS file: 1440 × 1440). Exact along
    the centre lines, increasingly off towards the plane's edges (tan vs
    equirect angle). A fisheye's crop is by its lens (90/fov of its
    circle). Zoomed with the thumbstick, the plane moves with the sphere's
    front and shrinks with it, so it still spans ±45° from the eyes. For
    where the viewer looks on the picture itself, use `gaze()`.
  - Back to the library (or the session ending) switches back to the
    console. Hiding the console does not change `screen()`.
- `frameRect` (on `content: "video"`, library playback and focus mode
  alike) is the rectangle of the **source frame** (px, top-left origin)
  that `viewport` shows; `viewport` is its size. Flat 2D: the whole frame;
  flat SBS: the left half; top/bottom: the top half; 180° / 360°: the
  90° × 90° crop at the centre of the left (top) eye, the part the stand-in
  plane spans (5760 × 2880 180° SBS: x 720, y 720, 1440 × 1440).
- Listener exceptions are caught and logged, never break the frame loop.

### Focus mode: another plugin's video (since 0.6.0)

For a plugin that plays a scene on stash's own scene page and keeps driving
that page's `<video class="vjs-tech">` (Skilltree's sessions: their pause,
seek and rate locks stay on the page). stash-webxr only displays it.

- `enter({mode})` requests an `immersive-vr` / `immersive-ar` session; call
  it straight from your click handler (requestSession comes first, before any
  await). It resolves `true` once the session runs (also when one already
  runs), `false` if it was refused. A session started this way never shows
  the library: it starts in focus mode. `supports()` says which modes the
  browser offers (both false on plain http).
- `focusVideo({video, sceneId})` (once `onSession` reports the session, or
  before: the request waits for one) shows that video, and nothing else: in
  VR a near-black void without shelves, hall, console or covers; in AR only
  passthrough. `video()` is read every frame (stash's player can swap its
  element); while it returns null the screen is hidden, and until the element
  has a picture (readyState ≥ 2) it is a black screen. The screen sits where the in-VR player puts it (flat
  3.4 m ahead, 180° / 360° sphere; AR scaled 0.6), the projection is guessed
  as in library playback from the scene's file names, tags and the frame's
  aspect, and the user's per-scene **View** choice still wins.
  stash-webxr adds no playback controls; the only way out is the usual one
  (the headset's system / menu button ends the session, the page's
  **Exit VR** bar and Escape). `screen()` reports `content: "video"` with
  `frameRect`. A later `focusVideo()` replaces the earlier one.
- `release()` returns to the library (a library player that was playing
  stays stopped). In a session started by `enter()` it changes nothing: the
  video keeps showing until the session ends. A stale `release()` (after a
  newer `focusVideo()`) does nothing.
- `hud(canvas, {placement: "below", widthM})` shows your canvas as a quad
  centred under the video screen (0.1 m below its lower edge; on a sphere
  2.4 m ahead, its top 0.5 m below the eyes), `widthM` wide (default
  1.6 m), as high as the canvas's aspect, tilted to face the eyes, scaled
  like the screen in AR. More HUDs stack downwards, oldest on top. The
  texture is uploaded when the HUD is added and again only after
  `update()`. Trigger or hand pinch on it calls `onSelect(x, y)` with canvas
  px (the canvas's `width` / `height`, not CSS px). HUDs show in focus mode
  and while the in-VR player plays a library scene (next section), not in
  the library itself. In focus mode the controllers' rays and cursors are
  drawn only while they point at a HUD, and nothing else takes the pointer.

### Playback: what plays in the session (since 0.7.0)

For a plugin that follows playback (drives devices from the scene's
script, shows subtitles, keeps statistics). stash-webxr only reports; it
does not know who listens.

- `playback()` is `{ sceneId, video, source }` while a scene plays in the
  session, else `null` (also outside a session). `onPlayback(cb)` calls `cb`
  at once with the current value, then on every change of the scene, the
  element or the source, and with `null` when playback ends: Back to the
  library, focus released, or the session ending (`null` comes before
  `onSession(null)`).
- `source: "library"`: the in-VR player plays a scene (Play = `vr`). `video`
  is the player's own `<video>`, which is not in the page's DOM. It stays the
  same element for the whole scene; the transcode fallback only changes its
  `src` (which resets `playbackRate` to 1, as any new source does).
- `source: "page"`: focus mode shows another plugin's page `<video>`.
  `video` is the page's element (re-read every frame; a swap by stash's
  player is announced), never the picture watch's mirror element: the page's
  element keeps the sound and the clock. A consumer that already follows
  stash's scene page can ignore it.
- `video` is the element with the real clock: `currentTime`, `paused`,
  `ended`, `seeking`, `readyState`, `playbackRate` and its media events.
  Library playback is this plugin's: a consumer may set `playbackRate` on
  it (and pause / play it). The console then shows the speed, progress
  keeps saving the resume time and the real time played, and the console's
  controls work as usual. Focus mode's page element belongs to the page and
  whoever drives it there.
- HUDs during library playback stand in a column to the right of the
  console (centred 50° right of ahead, 1.4 m away, top 0.1 m below the eyes,
  each `widthM × 1.4 / 3.4` wide so it looks as large as under a 3.4 m
  screen; not scaled in AR, like the console), oldest on top. Pointing works
  like on the console; a select on a HUD goes only to its `onSelect` (it does
  not bring a hidden console back, and the console's buttons under it are
  not pressed). They stay while the console is hidden.

### Gaze: where on the video the viewer looks (since 0.12.0)

`gaze()` answers, for the current pose, which pixel of the video picture
the viewer looks at. One function to poll (from `onFrame`, say); no
events, no smoothing. `null` outside a session and whenever no video
shows (the library, a focus request without an element).

- `x` / `y`: px in the **source picture**, top-left (0, 0); for
  side-by-side / top-bottom files the **left eye's** picture (whose
  top-left is the frame's). Always inside it: `0 ≤ x ≤ width`,
  `0 ≤ y ≤ height` of that eye's picture.
- `outsideDeg`: 0 while the gaze is on the picture. Looking beside it,
  `x` / `y` are the edge point nearest in angle (as seen from the eyes)
  and `outsideDeg` the angle to it, in degrees. An angle, so it reads the
  same on a flat screen, a 180° or fisheye sphere and at any zoom. A 360°
  picture has no edge: always 0.
- `source`: `"head"`, the headset's forward direction from the viewer
  pose. `"eyes"` is reserved for a real eye-tracking ray and is never
  reported without one; WebXR sessions give none today.
- `at`: `performance.now()` time of the pose it comes from (the XR
  frame's time).
- It follows the real projection, not `screen()`'s stand-in plane: the
  flat screen, an equirect 180° / 360° sphere (u across the longitude, v
  down from the zenith), a fisheye lens (equidistant, the Lens setting's
  field of view), the thumbstick zoom and the AR scale. Library playback
  and focus mode alike.

### Palette: looking like the console (since 0.8.0)

`palette()` gives the colors the console is drawn with in the running
session: stash's theme as the page showed it when the session started
(`source: "theme"`), or the clinical palette. `surface` is the console's
background, `surfaceAlt` a button on it, `edge` its rim; `text`, `muted`,
`accent` and `error` read on `surface`, `onPrimary` on `primary`. A HUD
that paints with them looks like part of the console. It is fixed for the
session, so read it when the session starts (in `onSession`) and paint
with your own colors when `palette` is missing.

## Unverified on hardware

Written and tested without a headset (unit tests, and a desktop harness
rendering the room and console with an ordinary camera). Not yet confirmed on the Pico browser:

- that the session starts with the requested optional features, and which
  of them the Pico grants (the readout will tell),
- spatial sound: that the Pico browser keeps the audio context running in the
  session, and how binaural recordings sound panned (Original is the way out),
- controller rays, hand-tracking pinch as `select`, squeeze, thumbstick axes
  at `axes[2]/[3]` (xr-standard mapping), haptic pulses on hover,
- alpha-packed and chroma-keyed passthrough against real studio files on
  the Pico (checked here only with synthetic frames built to the layout),
  and the default chroma values (similarity 0.22, smoothness 0.08, spill
  0.12),
- fisheye scenes against real files: the equidistant lens model (what
  ffmpeg's v360 and the open-source players assume; DeoVR and HereSphere
  correct MKX200 further, with a curve nobody publishes). The media-layer
  fallback shows fisheye as plain 180° equirect,
- the in-VR player: stash's direct stream on a video texture in the Pico
  browser (codecs, 8K frames, frame rate), sound started from an XR select,
  the per-eye layers for SBS / top-bottom, and the projection guesses
  against real VR files,
- writing the `webxr_view` scene custom field (`sceneUpdate` with
  `custom_fields.partial` / `remove`) and reading `custom_fields` in
  `findScene`, against a real stash v0.31,
- `sceneSaveActivity` / `sceneAddPlay` and the `ui` config's
  `trackActivity` / `minimumPlayPercent` against stash v0.31,
- the `resume_time` and `play_count` scene filters behind Continue watching /
  Recently played, against stash v0.31's schema,
- console legibility at 1.2 m wide and 1 m away, cover legibility at 3 m,
  and frame rate with the room (one instanced draw for 72 covers; atlas
  uploads at most 4 per second),
- whether the Pico browser offers `immersive-ar` with passthrough (the
  readout shows it), and how the room reads over the real one,
- an AR session that draws the opaque hall in place of a VR session (Enter
  VR on AR-capable browsers): whether it looks and performs the same
  (frame rate, hand tracking, the passthrough fade-in before the first
  frame), and switching passthrough mid-session,
- preview clips on a video texture in the Pico browser, and whether it
  allows preview sound inside the session,
- the **picture watch** (0.6.2), for "sound, no picture": while a video
  plays (focus mode or the in-VR player) it diagnoses
  - *audio only* (time runs, `videoWidth` stays 0 for 2.5 s: the headset
    does not decode the file's video codec) → first the **transcode**
    fallback: stash's MP4 transcode (the in-VR player switches its own
    element; in focus mode a muted mirror element plays it in step with the
    page's video, which keeps the sound and the clock, restarting the
    transcode with `start=` after a seek), then the media layer;
  - *frames stopped* (time runs, `getVideoPlaybackQuality()` decodes no
    frames for 2.5 s: stash's in-page element, or the whole page, stops
    decoding behind the session) → in focus mode first the **direct mirror**:
    an element of this plugin's own, outside the page, on the page video's
    own stream (`currentSrc`), following its time (seeking when it drifts
    0.4 s), pause and rate, silent (volume 0) while the page's video keeps
    the sound; then the **media layer** fallback: a WebXR media layer (`XRMediaBinding`,
    session feature `layers`, requested since 0.6.2) shows the element through
    the browser's compositor, a quad for flat screens and an equirect layer
    for 180° / 360°, behind three.js's projection layer, which leaves a
    transparent hole where the screen is; then the transcode;
  - *black* (frames decode but an 8 × 8 `drawImage` reads black or tainted
    for 5 s) → media layer, then transcode.
  Each fallback gets 5 s before the next is tried. Unverified on the Pico:
  whether a media layer keeps decoding behind the session, the quad
  layer's size convention, and stash honouring `start=` on its transcode.
- the themed hall (0.8.0): how the dark hall, its glows and the motes look
  on the Pico's LCD (dark blue-grey can look milky there), and whether the
  additive glows cost anything noticeable on its GPU,
- `playback()` (0.7.0): that the in-VR player's element keeps reporting
  time, pause, seeking and rate events while the page is behind the session,
  and that a consumer's `playbackRate` (down to about 0.1×) plays smoothly
  there; HUDs beside the console during library playback: legibility at
  1.4 m, 50° to the right, and whether that is comfortable to reach,
- focus mode: the page's video.js `<video>` on a texture while the page is
  behind the session, and `enter()` from a click on the page. First report
  (0.6.0): no picture in VR or AR. 0.6.1 adds the video readout (setting
  **Video debug readout**) to find out why: a page the browser counts as
  hidden during the session would stop the video's frames (a desktop test
  shows exactly that: time stops, texture uploads drop to 0).

## License

AGPL-3.0, like stash. three.js is MIT (`assets/three.LICENSE`).
