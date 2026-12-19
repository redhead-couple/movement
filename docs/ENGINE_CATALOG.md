# Movement: Partial Engine Catalog

This is a legacy parameter reference covering 22 effects and 5 advanced
transitions. It is not the complete inventory or the authoritative authoring
contract. Current Movement registries contain **28 effects and 6 advanced
transitions**, or **34 registered expression tools**.

Use [effects/registry.json](../effects/registry.json) and
[transitions/registry.json](../transitions/registry.json) for the current
inventory. Use the [Effect Authoring Contract](EFFECT_AUTHORING_CONTRACT.md)
and [Transition Authoring Contract](TRANSITION_AUTHORING_CONTRACT.md) for
current requirements. The implementation and maker for an engine determine
its current parameters; the older tables and architecture notes below may lag.

This catalog does not cover color-spread, pulses, focus-formation,
scattered-idea, scattered-orbs, adding-items-into-area, or alternating-panels.

## Engine Ecosystem Architecture

All runtime effects operate as dynamically imported ES Modules. To add a new effect to the system, it MUST adhere to the following architecture hook and registry definitions.

### 1. The Schema Extractor Contract (Upgrade A)

To achieve automatic, drift-less UI generation in the Effects Hub tools, an engine module MAY proactively export a `schema` constant mapping its parameter bounds.

```javascript
export const schema = {
    // Hidden internal property
    imgSrc: { type: 'string', hidden: true, default: '' },
    // Strict range parameter mapped to a range slider
    zoom: { type: 'number', min: 1, max: 3, step: 0.1, default: 1.5, label: 'Zoom Level' },
    // Type mapping to color picker
    color: { type: 'color', default: '#fbbf24', label: 'Marker Color' },
    // Type mapping to dropdown UI
    shape: { type: 'enum', options: ['star', 'sphere'], default: 'star' }
};
```

When modern Makers import the engine, they dynamically consume this `schema` to render HTML inputs autonomously.

### 2. The Engine Mount Execution Hook

Every module MUST cleanly export a `mount` function (or alias it). Specifically, `studio/player/player-runtime.js` calls `module.mount()`.

```javascript
export function mount(canvas, ctx, config) {
    let active = true;
    let animationId = null;

    // Initialization Logic -> config overrides defaults

    function loop(timestamp) {
        if (!active) return;
        // Draw frame
        animationId = requestAnimationFrame(loop);
    }
    animationId = requestAnimationFrame(loop);

    // CRUCIAL: Must return a teardown closure
    return () => {
        active = false;
        cancelAnimationFrame(animationId);
    };
}
```

- **Teardown Lifecycle:** The closure returned by `mount()` is stored by the runtime and executing during state changes or cleanup. Without it, `requestAnimationFrame` creates severe memory leaks over multiple slides.
- **Resize Lifecycle:** The `config.onResize(canvas)` callback is conditionally passed from the runtime. Engines must safely execute it when image dimensions load to update bounding boxes.

### Registry Synchronization

Creating a new engine requires that its UI endpoint exists in `effects/registry.json` or `transitions/registry.json`. If you neglect to register the engine, the hub GUI cannot load the builder modal that generates the configuration payloads documented below.

---

## Part 1: Visual Effect Entries Covered Here (22)

### 1. Rain
Simulates cascading weather patterns reacting to underlying image luminance.
* `imgSrc` (string): Image Asset
* `count` (number, default: 100): Density of drops
* `speed` (number, default: 15): Velocity magnitude
* `wind` (number, default: 0): Horizontal displacement variable
* `length` (number, default: 20): Stretch of drop vector
* `color` (string, default: '#a3c1e0')
* `opacity` (number, default: 0.6)
* `splashBounce` (number, default: 0.3): Secondary floor impact intensity
* `darknessReact` (number, default: 0.0): Luminance sensitivity modifier
* `blendMode` (string, default: 'source-over'): Paint operator (`screen`, `overlay`)

### 2. Zoom
Smooth Ken Burns scaling with localized target anchors.
* `imgSrc` (string)
* `zoomStart` (number, default: 1.0)
* `zoomEnd` (number, default: 1.2)
* `xStart`, `yStart`, `xEnd`, `yEnd` (number, default: 0.5): Cartesian view anchor
* `brightStart`, `brightEnd` (number, default: 1.0): Brightness modifier
* `duration` (number, default: 5.0)
* `startDelay` (number, default: 0.0)
* `easing` (string, default: 'smooth'): Either `smooth` or `linear`

### 3. Blur
Choose Start or End, set Fuzziness and drag the image or its corners to frame the shot.
Reverse swaps both views, including focus. Copy Start to End duplicates the first view.
Play Animation previews the change.

* `imgSrc` is the project image. A layer image can also supply the source.
* `blurStart` and `blurEnd` range from 0 (sharp) to 50 px and default to 20 and 0.
* `zoomStart` and `zoomEnd` range from 0.1× to 5× and default to 1×.
* `xStart`, `yStart`, `xEnd` and `yEnd` place the frame center in image coordinates from 0 to 1. All default to 0.5.
* For new effects the editor suggests the slide length plus 2 seconds, rounded to one decimal place. Auto uses the first audio clip or 5 seconds on silent slides. You can edit the suggested duration. Existing effects keep their saved timing. Without timing information the engine defaults to 3 seconds.
* `startDelay` defaults to 0 seconds. `easing` accepts `linear` (default) or `smooth`.
* Older effects use `blurIntensity` for the peak and `mode` for the direction. With `in` the image becomes sharp. With `out` the image starts sharp. Explicit endpoints take precedence.

### 4. Morph
New effects open in **Matched points**. Choose two images with similar framing.
**Auto Match** uses the bundled MediaPipe Face Landmarker offline. When
both photos have usable facial landmarks it matches the largest detected
face in each, with up to 13 editable pairs for the eyes, nose, mouth,
brows and outline. For group photos, **Choose faces** shows up to four
detected faces per image. Select a thumbnail for each side, then choose
**Match selected faces**. Only one face pair animates at a time.
With missing or unreliable faces it tries up to 12 general outline and
detail pairs. If matching fails, the preview dissolves until you add pairs.
Choose **Adjust Points** and drag a number in Start or End to correct it.
The close-ups show both positions while you drag. A red pin means you have
reached the movement limit. Release to keep the last safe position or press
Escape to cancel the drag. Nearby points follow gently on the active image.
Uncheck **Move nearby points gently** to move just one, or use arrow keys
for single-point adjustments. Click a feature in Start, then its counterpart
in End to add a pair.
Match a stationary feature at the same spot to pin it. Use
Halfway and the preview slider to check alignment. Remove deletes the selected
pair. Reverse switches the direction while keeping each point with its image.

Choose **Side by side** to edit both images together. **Hide points** gives
a clean view. The − and + buttons above the preview magnify the editor up
to 600%. Select a point to center it or press the percentage to fit both
images. **Undo** and **Redo** keep up to 60 edits for the current image pair.
Use Ctrl/Cmd+Z to undo and Ctrl/Cmd+Shift+Z or Ctrl+Y to redo. Replacing
an image or closing the editor clears this history.

**Advanced** affects playback. **Morph strength** ranges from a crossfade
to full deformation. **Protect background** adds stationary points around
the matched region to reduce stretching. It does not isolate a person or
freeze the camera. A shorter blend, such as 35% to 65%, reduces the time
that both images are visible. Choose Start and End to set zoom and pan.
Reverse also reverses the blend window and camera movement.

* `imgSrc` and `imgSrc2` are the image references. The first image sets the frame proportions.
* `autoMatch` is an editor preference. Manual edits and Clear Points turn it off.
  Auto Match asks before replacing manual points. Playback uses the saved pairs directly.
* `faceChoice` stores the optional selected detection index for each source.
  Thumbnails and the full face detection results stay in the editor.
* `morphStrength` defaults to 1 and `protectBackground` defaults to false.
  `blendStart` and `blendEnd` are fractions of the animation duration, defaulting
  to 0 and 1. The default timing follows the motion easing.
* `zoomStart` and `zoomEnd` range from 1 to 5, defaulting to 1. Pan centers
  `xStart`, `yStart`, `xEnd`, `yEnd` are normalized and default to 0.5.
  The camera crop stays inside the image.
* `method: "points"` warps a triangular mesh through up to 20 pairs. Each pair stores
  `{x, y, u, v}` in normalized coordinates on the first and second images respectively.
  The four corners stay fixed. Without pairs the images crossfade.
* Facial pairs also store a numeric `landmark` for labeling. Additional
  `faceSupport` pairs refine the mesh around the eyes, nose, jaw and lips.
  Both lists together are limited to 28 vertices plus the four corners.
  The player needs no model files. Model and runtime provenance are in
  `studio/maker/mediapipe/NOTICE.txt`.
* `method: "dissolve"` preserves the original zoom and opacity curves. Existing
  definitions without a method or points use this mode. `zoomAmount` defaults to 0.1.
* `duration` defaults to 3 seconds and `startDelay` to 0. Use `reverse` to run backward.
  New effects use smooth easing. Older effects keep linear timing.

### 5. Flash
Aggressive bloom and explosion flashes peaking into whiteouts.
* `imgSrc` (string)
* `intensity` (number, default: 2.0): Maximum brightness cap
* `speed` (number, default: 10): Frame modifier for attack cycle
* `decay` (number, default: 0.95): Falloff fraction
* `tint` (string, default: '#ffffff')
* `bloom` (number, default: 20): Blur overlay
* `triggerAtStart` (boolean, default: true)
* `hold` (number, default: 0): Wait frames before decay

### 6. Darken
Drifting vignette logic and ambient darkening sweeps.
* `imgSrc` (string)
* `startTime` (number, default: 0)
* `duration` (number, default: 5000)
* `yoyo` (boolean, default: false): Reverses animation after climax
* `resetAtEnd` (boolean, default: false): Hard snap to original state
* `zoomStart`, `zoomEnd` (number, default: 1.0, 1.2)
* `driftX`, `driftY` (number, default: 0)
* `darknessStart`, `darknessEnd` (number, default: 0.0, 0.5)
* `vignette` (number, default: 0.5)

### 7. Wipe
Directional hard slice replacements of underlying pixels.
* `imgSrc`, `imgSrc2` (string)
* `startDelay` (number, default: 0.0)
* `duration` (number, default: 2.0)
* `direction` (string, default: 'left'): `left`, `right`, `up`, `down`

### 8. Slide
Camera pan transition overriding old image buffers contextually.
* `imgSrc`, `imgSrc2` (string)
* `startDelay` (number, default: 0.0)
* `duration` (number, default: 2.0)
* `direction` (string, default: 'left'): Pushing direction

### 9. Ripple
Click to add up to 12 ripple points. Drag a numbered point to move it,
the gold handle to resize it or a timeline marker to change its start.
Use Paint area to restrict motion to water. Erase removes portions of
the painted area. Use whole image clears the selection.

* The main controls are Preset, Strength, Speed, Size and Duration.
  The nine presets keep existing points and painted areas. Duration
  defaults to speech length plus two seconds, falling back to slide
  length plus two seconds or five seconds without timing information.
* Advanced settings control direction, shape, reflections, repetition,
  interval and automatic raindrops. Reverse changes the wave direction.
  Rain uses a saved seed so it replays consistently offline.
* Soft edges blends the water into the photo inside the painted boundary.
  With Perspective selected, drag the horizon line to make distant waves
  smaller. Hold for original temporarily hides motion and editing guides.
* In Ripple path & floating objects, drag a line to create a wake. Drawing
  another line replaces it. Paint object marks the pixels that should bob
  together. Include the edges of the object. Erase object refines the
  selection. This uses the selected photo pixels without reconstructing
  any hidden background.
* Natural variation changes timing, strength and size using the saved seed.
  Seamless loop carries waves across the end of the cycle and repeats for
  the slide. Loop preview alone only
  repeats inside the editor.
* Water sound starts muted. Choose Raindrops, Splash or Gentle water and
  set the volume. The browser synthesizes the audio locally during playback.
  Seeking and editing are silent.
* Version 2 stores normalized point positions, relative sizes, start times
  in seconds and brush strokes. Overlapping waves displace the same mesh.
  WebGL interpolates the mesh. Canvas uses tiles on unsupported devices.

Original single-point effects retain their saved playback until edited.
Their earlier settings use milliseconds for start time and interval.
* `imgSrc` (string)
* `x`, `y` (number, default: 0.5): Drop origin
* `startTime` (number, default: 0)
* `count` (number, default: 1): `-1` is infinite
* `interval` (number, default: 800)
* `freq` (number, default: 0.02): Wave interference thickness
* `speed` (number, default: 15)
* `amp` (number, default: 20): Amplitude variance
* `decay` (number, default: 0.03)

### 10. Wind & Flow (`wave`)
Choose one of 12 presets, paint the parts of the image to animate and draw a direction arrow. Use Freeze to protect a region or add an anchor to hold a point still. The editor and player render locally using WebGL with a Canvas 2D fallback.

* `version` is 2. This replaces the former Wave line effect. Its old line parameters are ignored.
* `imgSrc` identifies the source image. The image stays still until an area is painted or Whole image is selected.
* `duration` is stored in milliseconds and displayed in seconds. The editor uses speech length plus two seconds when available. The engine fallback is 5000 ms.
* `areas` holds up to six independent regions. Each saves a `name`, `preset`, `strength`, `speed`, `gust`, `seed`, `softness`, `reverse` and `flow` flag. Flow gives continuous travel. Wind bends and sways. The seed keeps gusts repeatable. Hide and Solo only affect the editor preview.
* Each area's `arrow` contains two normalized [x, y] points. An optional `bend` marks the midpoint on a quadratic curve. The `paths` list adds up to seven more arrows using the same coordinates. Nearby arrows have more influence. `ramp` builds strength toward the arrowheads. Without an arrow the preset supplies the direction. The `whole` flag fills the initial mask.
* Area `strokes` and global `freeze` strokes store `width`, normalized `points` and an `erase` flag. Each mask supports 60 strokes of up to 200 points.
* With Smart Brush enabled, keep the center of the brush on the subject. On release the editor follows local color and opacity edges inside the stroke. It saves horizontal spans in the stroke's optional `mask` so offline playback uses the same selection without analyzing the source photo. If analysis is unavailable the editor reports that a regular stroke was used.
* Scroll to zoom up to 8×, then use Pan or hold Space and drag. Fit image resets the view. Browse previews all presets locally before applying them. These view settings are independent of the saved animation.
* `anchors` holds up to 32 normalized points shared across areas. `pinRadius` controls how far their influence extends.
* `seamless` defaults to true for looping. Turn it off to ease the motion in and out.

### 11. Affection
Quadratic Bezier particle emitters (classic 'orb/heart' streams).
* `imgSrc` (string)
* `startX`, `startY`, `endX`, `endY` (number, default: 0.2/0.5 -> 0.8/0.5)
* `speed` (number, default: 0.5)
* `flowRate` (number, default: 5)
* `spread` (number, default: 20)
* `curveHeight` (number, default: -100)
* `shape` (string, default: 'orb'): Target path geometries `orb`, `heart`
* `color` (string, default: '#ffb6c1')
* `size` (number, default: 15)

### 12. Diverge
Glow-additive splitting crossbeams out from origin centers.
* `imgSrc` (string)
* `color1`, `color2` (string, default: '#3b82f6', '#ef4444')
* `axis` (string, default: 'horizontal'): Render vectors
* `thickness` (number, default: 200)
* `intensity` (number, default: 0.8)
* `duration` (number, default: 3.0)
* `startDelay` (number, default: 0.0)

### 13. Ghost
Sinusoidal memory-drifting overlays using translation matrices.
* `imgSrc` (string)
* `opacity` (number, default: 0.5)
* `blendMode` (string, default: 'screen'): `screen`, `overlay`, `lighter`
* `driftX`, `driftY` (number, default: 20, 0)
* `scalePulse` (number, default: 0.05)
* `speed` (number, default: 2)
* `mirror` (boolean, default: false)

### 14. Route
Perspective-mapped abstract particle generators over background canvases.
* `imgSrc` (string)
* `symbol` (string, default: '!')
* `color` (string, default: '#ffffff')
* `opacity` (number, default: 0.85)
* `count` (number, default: 90)
* `speed` (number, default: 1.2)
* `size` (number, default: 64)
* `spread` (number, default: 1.0)
* `shape` (string, default: 'tunnel'): `tunnel`, `ring`, `spiral`, `stream`, `cloud`
* `startDelay` (number, default: 0)
* `duration` (number, default: 4)

### 15. Sequencer
Click to add points, drag to reposition, and use Earlier, Later or Reverse
to change their order. Numbering appears only while editing. The preview can
pause, restart, loop or seek to any time. Timing and Advanced hold the
optional controls, including per-point cues and appearance.

New sequences use the speech length plus two seconds, falling back to the
silent slide length plus two seconds or five seconds without slide timing.
Automatic cues fill the gaps between explicit cues. Reordering moves the
lights and keeps the cue times in order. Travel reserves a short final hold.
An older effect without a duration uses its saved interval and fade.
Rendering uses local canvas
operations and a cached image of at most 2,073,600 pixels.

* `imgSrc` (string)
* `points` (up to 120) contain normalized `x` and `y`, with optional `time` in seconds after the start delay, `color`, `size` and `intensity`.
* `mode` accepts `accumulate`, `single`, `trail`, `travel` and `pulse`.
* `style` accepts `glow`, `spotlight`, `ring`, `dot`, `sparkle` and `ripple`. Spotlight reveals the original image under the darkening layer.
* `connect` animates a line with the global color and `lineWidth` between points.
* `duration` is the length of one pass in seconds. `loop` repeats it after a single start delay.
* `interval` (number, default: 0.5)
* `startDelay` (number, default: 0.0)
* `color` (string, default: '#ffffff')
* `size` (number, default: 30)
* `intensity` (number, default: 1.0)
* `darken` (number, default: 0.5): Background suppression scale
* `dispersion` (number, default: 0.8)
* `fadeSpeed` (number, default: 0.5)

### 16. Frame-Animation
Animate a filmstrip of images on a separate movement path. New effects use
the speech track length plus two seconds. Silent slides use their configured
duration plus two seconds. Start and End edit the
character and background camera independently. Reverse swaps the endpoints
and reverses path points while keeping frame order. The Walk, Run, Fly,
Swim, Jump, Float, Bounce and Orbit presets produce editable paths.

In Timing, **Keep last frame until slide ends** freezes the final pose
and camera at the end of the last trip. It defaults to off and requires a
finite travel loop count. **Once and hold** controls the frame order while
the character is still moving. The two settings can be combined.

For multiple animated characters, put the scene on the slide background
and add a foreground Frame Animation for each character. The maker shows
the scene as a positioning guide. The slide editor shows the starting
poses. During playback each foreground draws only its frames and optional
shadow, including when an older effect has a saved reference image.
Use transparent frames or **Remove solid background** if the frame files
contain an opaque backdrop. Background camera controls apply to animations
on the background layer.

Click a numbered point to set its size, rotation, opacity, relative speed
and pause. Empty values interpolate automatically. Ghosts show the path
in the editor. Enter from and Exit to position the whole pose off screen.
Drag a Timeline divider to share time between two poses while preserving
the sequence length. Full screen offers replay, pause, half speed and
quarter speed. Preview controls and ghosts stay out of the exported effect.

Save beside the preset menu keeps movement and camera settings in local
storage for this editor. It leaves out media, alignment, color removal,
start delay and travel duration. Applied settings travel with the slide.

New effects use **Auto dissolve**. Frames share the sequence time equally
until individual holds are edited. Above 0.5 seconds per frame, the last
quarter of each interval blends into the next frame for up to 0.25 seconds.
Faster sequences and intervals of exactly 0.5 seconds use cuts. A loop
blends back to the first frame if playback continues. Play once holds the
last pose. Transitions do not extend travel or sequence times.
* `imgSrc` (string)
* `frames` (array of strings)
* `startDelay` (number, default: 0)
* `travelDuration` (number, default: 4)
* `sequenceDuration` (number, default: 1)
* `sequencePlayback` accepts `loop`, `once`, `reverse`, `random` and `pingpong`. Ping-pong adds the interior frames in reverse after each pass.
* `frameEdits` follows the order of `frames`. Each entry can set duration in seconds, scale, and offsetX and offsetY in units of character width. Changing the sequence duration scales the holds proportionally.
* `anchor` accepts `center`, `feet` or `head`. Auto-align estimates bounds offline using transparency or a uniform background and saves the resulting frame edits.
* `pathPoints` contains intermediate x and y coordinates and optional pauses in seconds. Smooth interpolation is on unless `smoothPath` is false. Pauses share at most 95% of the travel time.
* Each point can include `size` as a fraction of canvas width, `rotation` in degrees, `opacity` from 0 to 1 and `speed` from 0.1 to 5. Speed changes redistribute travel time.
* Walk and Run enable `syncSteps`. The `stride` setting measures character widths traveled per frame cycle. Adjust it to suit the poses. Pauses hold the current step.
* `groundShadow` uses a fixed ground line at `groundY`, a horizontal `shadowX` offset, `shadowDarkness` and `shadowSoftness`. Height above the ground reduces the shadow.
* `natural` can add breathing, anticipation, landing, banking, wind or elastic movement.
* `removeBackground` removes a solid `keyColor` across the filmstrip. Tune `tolerance` and `softness` for the edges. Matching colors inside the subject are affected too. Original files remain unchanged.
* `easing` accepts `linear`, `in`, `out` or `both`. Enable `alternate` for return trips on even travel loops and `flipReturn` to mirror those trips.
* `startRotation` and `endRotation` use degrees. Enable `followPath` to add the path angle, or `flipX` and `flipY` to reflect the character. Extra `motion` can be `float`, `bounce`, `sway` or `none`.
* `startZoom` and `endZoom` multiply the background size. Pan X and Y at each end use fractions from 0 to 1 of the extra image area.
* `frameTransition` accepts `auto` or `cut`. Existing effects without this field use cuts.
* `loops` (number, default: 1)
* `startX`, `startY`, `endX`, `endY` (number, default: 0.5)
* `startSize`, `endSize` (number, default: 0.25)
* `startOpacity`, `endOpacity` (number, default: 1)

### 17. Transform
Place an image on the stage with the alignment buttons, Fit or Fill. Drag
the image to move it, a corner to resize it or the round handle to rotate.
Hold Shift for 15° increments or double-click the rotation handle to reset.
Hold Alt while dragging to bypass snapping. After selecting the image, the
arrow keys move it one stage pixel. Shift increases the step to ten pixels.

The chain links Width and Height at their current ratio. Undo and Redo
work with Ctrl+Z and Ctrl+Y. Hold for original temporarily turns off the
appearance settings while keeping the same placement. Alignment guides,
history and comparison stay in the editor.

Appearance adds a silhouette shadow and a colored outline. Image
adjustments offers editable color presets. In Advanced, removing a solid
background samples the top-left pixel. Pick a different color if needed.
Matching pixels inside the subject can also disappear. All processing
is local and leaves the original image file unchanged.
* `imgSrc` (string)
* `stageWidth`, `stageHeight` (number, default: 1920, 1080)
* `x`, `y` (number, default: 50)
* `width`, `height` (number, default: 100)
* `scale` (number, default: 1)
* `opacity` (number, default: 1)
* `rotation` (number, default: 0)
* `anchor` defaults to `center`. Under Advanced, enable Show Anchor and drag the yellow point to set the rotation and scale origin. Reset to Center restores the midpoint. Both actions keep the image in place. A dragged anchor stores `{x, y}` as fractions of the visible image. Older named anchors keep their original frame positions.
* `shadow` enables `shadowDarkness`, `shadowSoftness`, `shadowDistance` and `shadowAngle` in degrees.
* `outline` enables `outlineColor` and `outlineWidth` in stage pixels.
* `removeBackground` enables `keyColor`, `tolerance` and edge `softness`.
* `temperature` adjusts warmth from −1 to 1. `grayscale` and `sepia` range from 0 to 1.
* `fit` (string, default: 'contain'): `contain`, `cover`, `stretch`
* `flipX`, `flipY` (boolean, default: false)
* `brightness`, `contrast`, `saturation` (number, default: 1)
* `blur` (number, default: 0)

### 18. Slideshow
Inter-image preloaded sequential iteration logic.
* `images` (array of strings)
* `interval` (number, default: 3.0)
* `transDuration` (number, default: 1.0)
* `transition` (string, default: 'fade'): Hardcoded internal switch mapping
* `fit` (string, default: 'cover')

### 19. Draw & Annotate
The registered engine ID is `highlight`. Draw on a local image, then play
the strokes in drawing order. Each stroke receives time according to its
length, with a minimum for short marks and dots. The final frame holds.
The previous star and sphere controls are retired.

* `imgSrc` selects the image. An empty source gives a white drawing surface.
* `strokes` stores up to 120 marks in order. Each mark contains a `tool`,
  six-digit hex `color`, `width` (1–100 units per 1000 on the longer side)
  and `points` (up to 480 normalized [x,y] pairs).
* `pen`, `marker` and `eraser` follow freehand gestures. Erasing affects
  the annotation layer only. `arrow`, `underline`, `ellipse`, `rectangle`,
  `check` and `cross` use two points. Shift constrains a circle or square.
  Click to stamp a check or cross, or drag to size it.
* `duration` defaults to speech length plus two seconds, then silent slide
  length plus two seconds, then five seconds if no timing is available.
  `startDelay` precedes the drawing. Both are in seconds.
* `showHand` enables a locally drawn hand and pencil. The eraser shows its
  contact area. Looping is a preview control.

---

### 20. Appear & Disappear
The `appear` engine animates a layer in three phases. Entrance defaults to
a 0.8-second fade. The layer stays visible until the slide ends unless an
exit is selected. Older effects with an `until` time and no exit style
play the entrance in reverse as before.

* `style`, `delay` and `duration` control entrance. `exitStyle`, `until`
  and `exitDuration` set the exit style, start time and duration. Times
  are in seconds from the start of the slide. Slide and Fly use separate
  `direction` and `exitDirection` edges.
* `x`, `y`, `size` and `rotation` set the pose after the entrance. The End
  pose uses `endX`, `endY`, `endSize` and `endRotation`. The two poses
  move together until End is edited. Coordinates and size are percentages.
  Rotation uses degrees. Fit centers the image and resets rotation.
* The Stay phase interpolates between the poses. `motion` adds float,
  breathe or sway. Advanced settings include `strength`, `opacity`,
  `shadow` and `shadowStrength`. With no exit, `windowSeconds` determines
  when movement settles. The final pose remains visible.
* Drag the timing bar dividers to change entrance duration or exit start.
  Reverse swaps the poses and the entrance and exit. Preview looping is
  local to the editor. All styles use the same local canvas renderer.

---

### 21. Cursor & Actions
The `cursor-move-and-click` engine animates a pointer on the slide. All
gestures are visual demonstrations. They never operate another application.
Saved effects without `actions` retain the original single-click playback.

* Choose Classic, Teacher, Tutorial, Touchscreen, Presentation or Focus.
  Presets change the pointer, feedback and sound while keeping the actions
  and their timing. Tutorial switches from arrow to hand near clicks and
  turns on a locally generated mouse sound.
* Click the image to add a destination. Drag a numbered marker to adjust
  it. Drag across the image to create a drag gesture with a purple drop
  point. Select an action to change its type, order or timing. Duplicate
  repeats the action at the same point. Drag a gold diamond to bend the
  selected path. Drag a timeline dot to retime a single action.
* Record captures pointer positions, pauses and clicks inside the preview
  only. Record new replaces the sequence on Stop or Escape. Continue
  recording appends a take. Undo restores the prior sequence. Turn off
  Reduce shake in Effects & sound to retain small pointer movements.
  Each of up to 120 actions can carry a recorded movement and a drag path.
  Each path stores up to 240 samples of relative time, x and y in [0, 1].
* Manual sequences share the speech length plus two seconds. The editor
  uses the slide length plus two seconds when speech is absent and five
  seconds if no timing is available. Recordings retain their pace by default.
  In Timing, enter move and action lengths in seconds or leave either blank
  for automatic timing.
* Start delay keeps the cursor hidden before the sequence. To display it
  immediately and wait two seconds, leave Start delay at zero, select
  Instant entrance and enter 2 in Before moving. The visible pauses
  before motion and after the last action share the sequence duration.
  Choose Instant, Fade or Pop for entrance and exit in Effects & sound.
* Effects & sound includes curved motion, a trail, spotlight, magnifier
  and locally generated mouse or touch sounds. Sound starts muted. For a
  foreground effect the lens samples the supplied slide background image.

### 22. Glow & Light (`soft-glow`)

Choose a preset or open **Browse** to preview the twelve light styles. Click on
the image to place a light and drag its circle to resize it. Choose **End** and
click the destination for motion. **Reverse** swaps the two positions. Use
**+ Light** for a separate color, rhythm or position.

* `version: 2` keeps the image at full framing. The original Soft Glow format
  with `strength` and `pulseSpeed` still opens and plays with its inset halo.
  Choose **Switch to Glow & Light** to convert the old effect before applying.
* `lights` stores up to eight sources. Each has a `preset`, `color`, `power`,
  `size`, `animation`, `speed` and `kind`. Spot lights use normalized `start`
  and optional `end` points. Paint stores brush strokes. Smart Glow stores the
  highlight mask and brightness threshold. Halo follows the image outline.
* Select **Light shape** for Round, Beam, Rays or Star. Drag the gold handle
  to aim and resize Beam or Rays. Width and Edge softness adjust the cone.
  **Pick from image** samples a color before any lighting is applied.
* **Light effects** adds texture-sensitive spill, lens flare for point sources
  and a simulated reflection. With Reflection enabled, drag the blue waterline
  or adjust its slider. Length controls the extent below it. Set Shimmer to
  zero for a still reflection.
* For Breathing, Flickering, Shimmering or Twinkling, **Animate spots
  independently** varies the rhythm of disconnected painted or Smart Glow
  highlights. Dense selections share up to twelve animation phases per light.
* **Light timing** sets `delay`, `length`, `fadeIn` and `fadeOut` in seconds
  within the slide. A blank duration stores zero and runs until the end.
  Edit mode keeps delayed lights visible for placement. Play or scrub to
  check the actual timing.
* Open **Manage** to rename, lock or duplicate a light. Hide and Solo only
  affect the editor preview. Names and locks are saved with the slide.
* **Protect** keeps painted regions unchanged by both glow and darkness.
  Smart Brush uses nearby color and opacity edges. Stored selections replay
  locally without reading the original image pixels again.
* `duration` is measured in seconds and defaults to speech length plus two
  seconds when available. Advanced settings include `darkness`, `fade` in
  seconds at both ends and `seamless` looping. Looping paths travel out and
  back. Turn off looping to finish at the destination.
* Rendering uses local WebGL or Canvas 2D. Reduced-motion playback keeps
  lights still. Zoom, Pan, Fit image and Hold for original only affect editing.

---

## Part 2: Advanced Transition Entries Covered Here (5)

> Unlike Visual Effect engines which attach via `mount()`, Transition Engines attach to dual HTML element trees via `runTransition({ outgoing, incoming, config, duration, onComplete })`.

### 1. Split-Wipe
Dual-polygon slicing animations.
* `axis` (string, default: 'vertical'): `horizontal`
* `mode` (string, default: 'open'): `close`
* `gapBlur` (number, default: 8)
* `easing` (string, default: 'ease-in-out')

### 2. Soft-Wipe
Masked directional linear clipping overlays.
* `direction` (string, default: 'left'): `left`, `right`, `up`, `down`
* `blur` (number, default: 10)
* `easing` (string, default: 'ease')

### 3. Light-Sweep
Radiant additive gradients scaling across clipping boundaries.
* `direction` (string, default: 'left'): `left`, `right`, `up`, `down`
* `bandWidth` (number, default: 22)
* `intensity` (number, default: 0.75)
* `blur` (number, default: 8)
* `easing` (string, default: 'ease-in-out')

### 4. Iris-Wipe
Circular expansion scaling mask revealing target layer context.
* `origin` (string, default: 'center'): `top-left`, `top-right`, `bottom-left`, `bottom-right`
* `softness` (number, default: 18)
* `easing` (string, default: 'ease-in-out')

### 5. Blur-Crossfade
Scale interpolation combined with heavy CSS kernel blurring.
* `blur` (number, default: 18)
* `scale` (number, default: 1.04)
* `easing` (string, default: 'ease-in-out')
