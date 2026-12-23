# Movement: Partial Engine Catalog

This is a legacy parameter reference covering 33 effects and 7 advanced
transitions. It is not the complete inventory or the authoritative authoring
contract. Current Movement registries contain **34 effects and 8 advanced
transitions**, or **42 registered expression tools**.

Use [effects/registry.json](../effects/registry.json) and
[transitions/registry.json](../transitions/registry.json) for the current
inventory. Use the [Effect Authoring Contract](EFFECT_AUTHORING_CONTRACT.md)
and [Transition Authoring Contract](TRANSITION_AUTHORING_CONTRACT.md) for
current requirements. The implementation and maker for an engine determine
its current parameters; the older tables and architecture notes below may lag.

The editor offers 33 effect choices. Scattered Orbs stays registered for
older slides. Its original controls and alternating-panels are not covered here.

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

## Part 1: Visual Effect Entries Covered Here (33)

### 1. Weather & Atmosphere (`rain`)

Choose Rain, Snow, Leaves, Dust, Fog or Fireflies on a background or foreground
image. Twelve presets include Gentle Snow, Stormy Night and Magical Forest.
New slides use Spring Shower with 55% steady intensity, 100% speed, a 170°
direction and sound off. The pattern is repeatable until you select New pattern.

* Drag on the image or turn the arrow. The angle runs clockwise from up.
* Choose Steady, Build up or Fade away. Select Start or End to adjust either
  intensity with the same slider. Reverse swaps different intensities.
  With steady weather it reverses the wind.
* Under **Timing**, **Keep playing until slide ends** is checked for new
  weather and older steady weather. **Delay** sets the start. **Duration**
  shows the remaining time, including the pause after narration. Both layers,
  snow buildup and sound follow the current slide even if its length changes.
* Uncheck the box to set a fixed **Duration**. **Fit to slide** copies the
  remaining time once. Weather and its sound stop at the selected time.
  Older build-ups and fades keep their saved timing until you change it.
  Choose **Steady** to keep the same intensity throughout the slide.
* Choose Match weather or a specific sound and adjust volume. Rain, wind,
  rustling leaves and night insects are synthesized offline. Volume follows
  intensity. Advanced settings include depth, size, blending and color.
* The engine retains the original Rain identifier and reads old settings.
  Drop count maps to bounded intensity, and speed and wind become a direction
  and speed. Patterns and very dense storms can look different.

#### Weather area and layers

Choose **Weather area** above the preview. **Paint** limits weather to green
areas. **Protect** keeps coral areas clear, even inside a painted area.
Protect alone leaves weather everywhere else. Undo, Redo and Clear edit the
selection. **Done** hides the guides. The guides never appear in the slide.

**Second weather** adds another type with its own intensity and speed. Both
layers share the weather area, timing and gusts. Fog drifts horizontally as a
second layer. Rain, snow and other particles share a 120-particle limit.

#### Advanced settings

* **Wind gusts** varies drift over time. **Seamless motion** repeats the
  particle and mist pattern over 2–60 seconds. For constant intensity choose
  Steady. The intensity envelope and lightning interval remain independent.
* With Rain, **Gentle lightning** adds one slow wash at most every six seconds.
  Optional thunder follows the light. Both are off by default and suppressed
  by the device's reduced motion preference.
* With Snow, increase **Snow buildup** or select **Draw ground** and drag a
  line across the picture. **Use bottom** restores the default ground.
  Snow builds over the duration. Seamless motion adds a gradual melt.

#### Sound

Choose **Weather sound → My recording** to import or reuse an audio file
from the project. In exported projects the effect uses the relative
`audio/` reference. Keep the audio folder with the portable player.
**Fade in** starts after the weather delay. **Fade out** follows the slide
ending. **Lower during narration** reduces weather and thunder volume to
28% while the slide's primary speech track is audible. The maker previews
weather alone. Check narration balance in slideshow playback.

#### Legacy Rain settings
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

### 5. Light Sweeps & Flares (`flash`)

Open **Color & Light → Light Sweeps & Flares**. Choose a style, adjust
**Intensity** and press **Play**. All six styles work offline on background
images and transparent foregrounds.

* **Light Sweep** moves a soft band across the picture. **Golden Shine**
  adds a narrow highlight and glints.
* **Lens Flare** draws an optical streak with reflections toward the center
  of the picture. **Sunburst** adds a glowing center and rotating rays.
* **Camera Flash** gives a short exposure with an afterglow. **Lightning
  Flash** lights up the sky with uneven bursts. Both start with **Gentle
  flash** enabled and play once. Gentle flash reduces brightness and slows
  the fastest repeats. For a slide without flashes, use a different style.
* Drag **1** for Start or **2** for End. Select either button to position
  the light with a click or arrow keys. **Reverse** swaps the direction.
  The editor shows the light at the selected position even when it fades
  to zero in playback. Use the timeline to see the actual exposure.
* **Light Brush** limits the selected light to a painted area. Paint starts
  with an empty area. Starting with Erase keeps everything except the erased
  area. Undo reverses a stroke, Reset restores the whole image and Done hides
  the green guide. Hold **Before and After** to view the unlit original.
* In **Advanced**, choose **Add light** for up to five lights. Select a
  light to edit its own style, motion, brush area, delay and duration.
  **Find bright spot** suggests a location on the original picture and puts
  both ends there. Cycle through suggestions, drag to refine or undo placement.
* Enable **Curved light path** and drag the middle handle to bend the path.
  **One Way** travels from Start to End. **Back and Forth** completes a
  round trip in one pass. **Breathing** adds a slow rise and fall in brightness.
  **Random Sparkles** adds glints that repeat consistently when you replay.
* **Start delay** waits once before the first pass. **Light texture** offers
  Soft, Sharp, Dreamy and Cinematic. Use the timeline to preview all lights
  together, including their delays.
* **Advanced** also contains color, warmth, angle, size, fade softness and
  separate Start and End intensity. **Keep in place** sets both points to
  the selected position. **Reset this style** restores its light settings.
* **Duration** controls one pass, starting at narration length plus two
  seconds or the slide length on silent slides. **Keep playing until slide
  ends** repeats the pass. With it off, the picture remains after the fade.

New effects use `lightVersion: 1`. Existing Flash slides retain their
attack, hold, decay, bloom, tint when opened and saved.
Choosing a new style or editing a light setting switches to the new controls.

### 6. Spotlight & Shadows

Choose **Spotlight**, **Flashlight**, **Candlelight**, **Moonlight**, **Window Light**,
**Venetian Blinds**, **Passing Shadow**, **Mystery**, **Cinematic Focus**,
**Lights Out**, **Guided Spotlight**, **Sunrise**, **Light Rays** or **Shimmer**.
The thumbnails use the current picture. All lighting and blur
are rendered locally on a canvas.

* Select **Start** or **End**, drag on the picture and adjust size, brightness
  and scene darkness. **Reverse** swaps the direction for the entire effect.
* Choose **Guided Spotlight** and **Set stops on picture**. Click two to 24
  locations in order and select **Done**. Drag numbered markers in **Edit stops**
  to refine the route. **Pause at stops** sets the share of each trip spent
  resting, divided equally across all stops.
* Choose **Fit object** and drag a rectangle around a subject. **Same at Start
  and End** replaces any path with a fixed oval and locks it to the picture.
  Clear that checkbox to adjust just one endpoint. Width and angle are shared.
* Reverse **Sunrise** for a sunset. **Light Rays** adds shafts of light with
  optional floating dust. **Shimmer** sweeps a narrow reflection across the image.
* Use **+ Light** to add up to six lights or shadows. **Draw path** replaces
  the selected light's straight movement with a freehand route. **Keep lit**
  paints areas of the image that stay visible and sharp. Erase, undo or redo
  individual strokes.
* Advanced settings include shape, angle, oval proportions, softness, flicker,
  tint, background blur, vignette, zoom and drift.
  Select a light to change its color and strength independently. **Lock light
  to picture** makes the light and its path follow the picture's zoom and drift.
  On a straight route, **Stay on this point** copies the selected position
  to both endpoints.
* **Switch this light on and off** uses seconds after the effect delay. Leave
  the off time at zero to keep the light on. Switch instantly, fade or flicker.
  The schedule runs once even when the movement repeats. Use Replay to check
  the timing. Endpoint editing shows lights regardless of their schedule.
* Choose **Play once**, a return trip or continuous movement. **Fit to slide**
  uses the time remaining after the delay. Continuous movement follows the
  slide by default. Uncheck **Keep playing until slide ends** to set a duration.
  **Keep final appearance** holds the last frame in Play once mode.

The engine ID remains `darken`. New effects use `spotlightVersion: 1` and
store `startDelay`, `duration` and `period` in seconds. Each entry in `lights`
has `start` and `end` arrays containing normalized x and y, size and brightness
in percent. Paths and brush strokes store pairs of normalized coordinates.
Each light can store `guided`, `pause`, `color`, `colorStrength`, `dust`, `lock`,
`onAt`, `offAt` and `switchStyle`. Earlier Spotlight slides default to their
existing freehand paths and screen positions with no extra color or switches.
Existing Darken effects use the original renderer with millisecond `startTime`
and `duration`. Applying an edit converts the old settings to the new format.

### 7. Wipe & Compare
Choose two pictures in **Reveals & Transitions → Wipe & Compare**.
Drag the divider in Before & After or choose Draw a path and trace a
continuous stroke. The reveal follows the stroke and then fills the rest.
Use **Align second picture → Auto align** to estimate zoom and position
from local copies of two similar pictures. Check the translucent preview,
then drag to refine or undo the match. Auto align can leave part of the
first picture visible around the edges. Reset alignment restores cover fitting.

* In **Before & After**, drag a straight divider and choose **Keep this split**.
  When Stop or Pause is selected, dragging updates the stop position directly.
  **Advanced** lets you label the two pictures. Labels follow their pictures.
* Choose **Direction → Paint areas** and paint one stroke for each area.
  The numbers show the order. Undo last removes a stroke, Done accepts the
  sequence and Cancel restores the previous settings. Drag the cross for
  Circle outward or Clock sweep. Center origin resets it.
* In **Advanced → Sync to speech**, play or seek through slide narration.
  Mark Start, Pause and Continue in order, then choose With speech to review.
  Only the timing is saved. Marking a late cue can extend an editable duration.
  Clear marks removes the start delay and pause.

* Engine `wipe` keeps the original pixel crop and seam for saved Wipes without
  `wipeVersion`. New effects and edits that use a new style use `wipeVersion: 1`.
* `imgSrc` and `imgSrc2` are local project images. The second image covers
  the first by default. `zoom` ranges from 1 to 4 (0.5 to 4 when auto alignment
  enables `allowEdges`). `offsetX` and `offsetY` are
  fractions of the first picture's width and height.
* `style` supports `classic`, `compare`, `soft`, `brush`, `ink`, `watercolor`
  and `light`. Advanced controls include `softness` and `lineColor`.
* `direction` supports `left`, `right`, `up`, `down`, `diagonal`, `circle`,
  `radial`, `draw` and `areas`. A drawn `path` stores up to 128 normalized points.
  Up to twelve `areas` use the same format. The brush `radius` is relative
  to the shorter side. `centerX` and `centerY` default to 0.5.
* `ease` defaults to constant motion. The other choices are `smooth`, `in`
  and `out`. `labels` holds first and second captions for straight comparisons.
* `startDelay` defaults to zero. `duration` includes any pause or return.
  It defaults to two seconds in the standalone maker.
* `finish` can keep the second picture (`stay`), hold both (`half`) or
  return to the first (`return`). `pauseHalf` pauses a full reveal at
  `stopAt`, which defaults to 0.5 and also sets the final split for `half`.
  An optional `pauseTime` gives the seconds from the end of the start delay
  to the start of the pause.
  `hold` sets the pause in seconds or the time before returning.
  `reverse` starts with the second picture.

### 8. Slide & Push
Open **Reveals & Transitions → Slide & Push**, choose a second picture
and select a movement tile. Drag the preview to explore the movement.
Use **Adjust pictures** to zoom and drag the first and second pictures
independently. Reset this picture only changes the selected picture.

* The engine keeps the identifier `slide`. Existing slides without
  `slideVersion` retain the original stretching, timing and seam. New
  effects use `slideVersion: 1` and fit both pictures without stretching.
* `style` supports Classic Push, Slide Over, Slide Away, Carousel,
  Card Stack, 3D Cube, Page Turn, Book Mode and Panorama (`push`, `over`,
  `away`, `carousel`, `cards`, `cube`, `page`, `book`, `panorama`).
* Book Mode unfolds the second picture across two pages with a central
  spine. Reverse closes the book. Panorama pans across adjacent pictures
  horizontally or vertically. Use **Panorama overlap** to blend matching
  edges, or set it to zero for an image already split in two.
* New Page Turns use a curved sheet (`paper: 1`). Existing Page Turns retain
  their original fold until you select Curved paper or reselect the preset.
* `imgSrc` and `imgSrc2` reference project pictures. `zoom1` and `zoom2`
  range from 1 to 4. Offsets use fractions of the frame dimensions.
* Start delay and Duration are under Timing. Duration includes any hold or
  return. Pause or stop at the selected position by dragging the preview.
  Reverse starts with the second picture. Start and End preview the actual
  endpoints, including the return to the first picture when selected.
* Advanced provides Smooth, Constant, Accelerate, Slow down, Bounce and
  Gentle settle. Depth adjusts perspective or shadows where applicable.
* **Movement distance** controls the portion of the journey to complete.
  Set Slide Over to 40% to leave part of the incoming picture visible.
  Camera zoom and motion blur are optional. Blur fades at holds and stops.
* **Draw entrance path** switches to Slide Over. Draw toward the center,
  then release to preview. The picture enters from outside the nearest
  edge, follows the stroke and lands in the center at full distance.
* Sound defaults to Off. Choose Page turn, Swoosh, Card slide or a local
  audio file. A custom sound stores the first four seconds at most, in mono.
  Use Test sound to audition the clip and adjust its volume.
* Under **Sync to speech**, play the local narration or seek to a time,
  then mark Start, Pause and Continue in order. With speech previews the
  result. Only the timings are saved. Late cues can extend an editable duration.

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

### 11. Magic & Celebration (`affection`)

In **Atmosphere & Emotion**, pick Hearts, Confetti, Sparkles, Fireworks,
Magic trail, Balloons, Custom or Orbs. The thirteen presets include Well Done,
Happy Birthday, Magical Discovery and Love and Friendship. New slides start
with floating hearts, steady intensity and sound off.

* New **Continuous** effects have **Keep playing until slide ends** checked.
  **Delay** sets the start time. **Duration** shows the remaining time.
  The player follows the current slide length, including time after narration,
  even if the slide length changes later. **Speed** controls particle movement.
* Uncheck the box to enter a fixed **Duration**. **Fit to slide** copies
  the remaining time once. **One burst**, repeated bursts and speech marks
  keep their own timing. Particles and sound stop together.
* Saved effects with a fixed duration retain it when reopened. Check the box
  to make one follow the slide automatically.
* Earlier continuous effects retain their original intensity ramp and
  continue at the final intensity. Change Duration or choose Fit to slide
  to give one of these effects a stop time. Changing timing replays the preview.
* Choose **Start** or **End** to set that intensity. **Steady intensity**
  links the two again. **Reverse** swaps the intensities and reverses travel
  along the path or direction. A point burst can also converge inward.
* **Draw path** lets you trace a route or drag A and B. For a simple curve,
  use the Curve slider under Advanced settings. **Place bursts** lets you
  position up to six centers. Drag to move a center, then choose Done.
* Under **Direction**, choose **Collect at a point**, position the target
  and choose **Done**. **Reverse** scatters the particles from that point.
  **Follow a shape** moves particles around a heart, circle or star, or
  along a shape you draw in one stroke.
* **Custom** mixes up to eight pictures with their proportions and transparency
  intact. Choose the first picture, then add more from the project. Click a
  thumbnail to remove it. The first picture uses `imgSrc2` and the others
  use `images`. They stay separate from the slide image and the next slide.
* Under **Advanced settings**, choose **Fade out** for a soft ending or
  **Let particles finish** to stop producing new particles as the effect
  ends. Both stay within Duration. **Slide picture** can appear or disappear
  through a sparkling circle that expands or contracts from the center.
* **Protect areas** keeps particles and sparkles off text and faces. Brush
  over the picture, adjust brush size as needed and choose **Done**.
  **Undo** removes the last edit and **Reset** clears the painted areas.
  This mask affects particles only. The picture itself still appears or
  disappears in full.
* **Repeat bursts & sync to speech** accepts up to 32 bursts. Interval
  measures the time between starts. A burst ends at the next start, after
  2.5 seconds or when Duration expires, whichever comes first. A single
  unmarked burst uses the full Duration.
* Play or scrub the narration and click **Mark burst now** at each word.
  The first mark switches to burst mode and uses the full slide. Marks
  use seconds from the start of the slide and override regular repeats.
  Click a mark to remove it. **Clear marks** restores regular timing.
  Without narration, mark preview times or choose a local timing recording.
  Only the marks are saved, so the guide never doubles the slide audio.
* Choose automatic sound matching, applause, cheering, magic chimes, pops
  or a recording in the slideshow editor. The built-in sounds are generated
  offline. Project recordings use relative `audio/` references. Volume
  can decrease automatically during speech.
* Advanced settings include size, spread, opacity, palette, a single custom
  color and New pattern. The seed and path are saved with the effect.

#### Legacy Affection settings

Earlier slides still use their original heart or orb curve. The updated
renderer uses elapsed time and a bounded particle count. Individual particles
and density can differ from the original random animation.
* `imgSrc` (string)
* `startX`, `startY`, `endX`, `endY` (number, default: 0.2/0.5 -> 0.8/0.5)
* `speed` (number, default: 0.5)
* `flowRate` (number, default: 5)
* `spread` (number, default: 20)
* `curveHeight` (number, default: -100)
* `shape` (string, default: 'orb'): Target path geometries `orb`, `heart`
* `color` (string, default: '#ffb6c1')
* `size` (number, default: 15)

### 12. Split & Join (`diverge`)

Choose **Paths & Guided Motion → Split & Join**. New effects start with
**Split Apart**. Select **Join Together** to assemble the picture, or
**Curtain Opening** and **Curtain Closing** to fold it toward the edges
and back. Each effect acts on a single image. For a reveal, put the
picture you want to reveal on the background and open the foreground.
The checkerboard in the editor indicates transparency.

1. Choose horizontal, vertical, diagonal or radial movement. Pick 2, 4,
   6 or 8 sections and drag the split point on the image. Arrow keys
   make fine adjustments. **Center** restores the midpoint.
2. **Opening** controls separation. **Start** and **End** show the two
   poses. **Reverse** swaps the direction while keeping your settings.
3. **Hold final frame** leaves the result visible. **Return once** and
   **Repeat until slide ends** include the outward trip, hold and return
   in one duration. Hold can take up to 80% of that time. Preview runs
   one cycle. The start delay applies once.
4. Under **Advanced**, choose Flat, Tilt, Rotate or Fold, adjust edge
   glow and color, or switch between Smooth, Bounce and Steady motion.

**Paper Tear** starts with a ragged edge. **Zipper** opens progressively
from the top or left, and **Magnetic Join** accelerates into a gentle snap.
Use **Reverse** to put the paper back together, zip the picture closed or
pull it apart. Zipper uses two sides and its own moving seam.

- **Edge** offers Straight, Curved, Zigzag, Wavy and Torn paper. Choose
  **Draw your own** and drag a single line across the photo. Release to
  finish. The editor extends the ends to the image boundaries and chooses
  the direction of separation. Freehand cuts produce two pieces. Use
  **Draw again** to replace the line or **Cancel drawing** to keep it.
- **Reveal another image** places a second project picture behind the
  sections. It fills the area and crops excess width or height equally.
  Clear the option to reveal the underlying slide again.
- **Advanced** includes soft shadows and stagger. A higher stagger delays
  adjacent sections within the selected duration. Shadows and stagger
  default to zero for older slides.
- **Sync to audio** follows a local slide or music track. Choose Music,
  Speech or Strong beats. Accents affect the travel of the pieces or the
  intensity of Light Beams. They preserve the chosen endpoints and hold.
  The editor saves the rhythm with the effect for offline playback.

Existing Diverge slides load as **Light Beams**, with their original
horizontal or vertical axis, colors, thickness, intensity and timing.
The beams expand and fade over the last fifth of the duration. Reverse
moves the beams inward. New edits retain the `diverge` engine ID and
use `splitVersion: 1`. The maker and player use local image data and
the same canvas renderer for preview, desktop and offline export.

### 13. Motion Trails & Echoes

Choose **Motion Trail**, **Super Speed**, **Dream**, **Memory**, **Ghost**,
**Magic Trail**, **Rainbow Echo**, **Time Freeze**, **Spirit Rise**,
**Cinematic Echo**, **Shooting Star**, **Butterfly Flight**, **Bouncing Ball**
or **Into the Distance**. A transparent foreground image makes the individual
copies easiest to see. Background photos keep a stationary original by default.

* Select **Start** or **End** and drag on the picture. Adjust size and opacity
  at each end. The arrow keys move the selected point. Hold Shift for larger steps.
* Use **Draw path** to trace a route. **Straight line** clears the curve.
  **Reverse** swaps the direction of travel, size and opacity.
* **Click points** builds a smooth route through two to 24 positions. Drag a
  number to move it. Select a point to choose the speed to the next one or
  a pause in seconds. Press **Done** to use the new route. **Cancel** keeps
  the previous one. Speeds are relative to the trip duration. If pauses
  would use more than 80% of a trip, they shorten proportionally.
* **Follow direction** rotates the subject and its echoes with the path.
  Use **Direction offset** in Advanced settings for a picture that initially
  faces a different way. Zero assumes that the subject faces right.
* **Trail strength** and **Echoes** control the intensity and number of copies.
  **Time Freeze** leaves a pose at each milestone. Other presets draw the
  preceding positions at progressively lower opacity.
* Under **Advanced settings**, adjust **Size of oldest echo** below 100% to
  shrink the trail or above 100% to grow it. Choose a sparkle amount and
  color. **Landing** offers a gentle bounce, overshoot and return, soft
  landing or elastic spring. **Speed** can also accelerate or slow down.
* For a simple, flat background, choose **Remove solid background** and click
  the unwanted color. Check the transparent area against the checkerboard.
  Adjust tolerance, then press **Done**. Only connected pixels are cleared.
  **Restore** brings them back. The original file is unchanged.
* **When movement ends** can keep the trail, remove it immediately or reserve
  part of the duration for a fade. The subject has its own visibility and
  endpoint opacity. To set a trail ending in Continuous mode, first uncheck
  **Keep playing until slide ends** and set the duration.
* **Fit to slide** uses the remaining time after the delay. **Continuous**
  follows the slide by default, with an independent cycle length. In **Play
  once**, turn off **Keep final appearance** to return to the starting pose.

The engine ID stays `ghost`. Version `echoVersion: 1` stores `start` and `end`
as normalized x, normalized y, size percent and opacity percent. A path has
up to 128 normalized coordinate pairs. Clicked points store normalized x and y,
outgoing speed and pause seconds. The editor saves a compact selection mask
so offline players can apply it without reading pixels from local files.
Timing uses seconds. The local canvas renderer samples past positions from
the clock with a maximum of 16 echoes and 60 sparkles.
Original Ghost slides retain the original drifting renderer. Applying an edit
converts drift, speed and pulse to approximate travel, cycle and breathing
settings while retaining the original picture, opacity, blend and mirror choice.

### 14. Symbols & Expressions (`route`)
Choose a symbol, enter text or pick a picture. Click or drag on the slide
to position it. The arrow keys make small adjustments. Center and Reverse
are available beside the preview. A preset supplies its color and motion.
When a group motion is selected, changing the symbol keeps that motion.

Use **Style** to add a speech or thought bubble. Drag the turquoise circle
to the speaker. **Place tip** also lets you click the speaker directly,
and **Reset tip** makes the pointer follow the bubble again. **Comic**
offers six word presets and accepts custom text.

**+ Add expression** builds a story of up to eight reactions. Select a
numbered reaction to change its position, content and animation. Replay
shows the whole story. With four expressions on an eight-second slide,
**One after another** starts them at 0, 2, 4 and 6 seconds. **All together**
shows them at once. **Set times** allows overlapping reactions. Times are
relative to the effect delay. Leave the end empty to use the full remaining
time. Each picture reaction uses the same project picture.

Advanced settings include entrance, exit and **Stay still after a brief
motion**. Automatic exits respect the final hold setting. An explicit
exit removes the expression at the end of its time. Sound defaults to Off.
Pop, Bell, Success chime and Surprise use local Web Audio synthesis. Use
Listen to audition the selected sound or Replay to hear the story.

* `expressionVersion: 1` selects the new renderer. The effect ID stays
  `route`. Existing slides without this version keep their original renderer.
  Editing and saving converts the old character to text, estimates relative
  size using a 540-pixel reference height and limits groups to 96 symbols.
* `imgSrc` is the slide image. Choose `kind` of `icon`, `text` or `custom`.
  The 12 built-in icons are drawn locally. Text uses `symbol` for up to 24
  characters for a plain symbol or 64 for bubbles and comics, including
  numbers and emoji. Emoji appearance depends on the
  local fonts. A custom picture uses `imgSrc2` from the project.
* The first expression stays at the top level. `extra` holds additional
  expressions. `arrangement` is `sequence`, `together` or `manual`. Manual
  windows use `at` and `until` in seconds, with zero for an open end.
  `tipX` and `tipY` are normalized image coordinates.
* Single motions are `pop`, `bounce`, `pulse`, `wiggle`, `shake` and `float`.
  Group motions are `rise`, `burst`, `tunnel`, `ring`, `spiral`, `stream`
  and `cloud`. Set the motion with `shape`. Groups also expose `count`
  and `spread`.
* `x` and `y` range from 0 to 1. Size is a percentage of the shorter
  side. Adjust `color`, `outline`, `opacity`, `angle`, `speed` and `reverse`.
* `startDelay` and `duration` are seconds. Continuous mode defaults to
  `keepUntilSlideEnd`. Turn it off for a fixed duration. Play once
  supports `fitSlide` and `keepFinal`. Clear the latter to fade out.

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

### 18. Photo Story
Open **Sequences → Photo Story**, add pictures, pick a style and press Play.
Storybook uses turning pages, gentle zoom and a quiet page sound. Cinematic
pans across dissolves, Photo Album slides cards, Memories uses Ink Spread,
and Classic Slideshow keeps the photos still during each hold.

Drag thumbnails or use Earlier and Later. Select a picture to change its
time, zoom, movement, outgoing transition and sound. Drag on the preview
to adjust the crop. Click the arrow between pictures to preview the change.
Reverse flips the order and keeps transitions between the same pairs.

A new story fits narration plus two seconds. Without narration it uses the
slide time when available, otherwise four seconds per picture. The transition
is included in the picture time and capped at 80% of it. Start delay is
separate. Editing a picture time changes the total in the editor. Auto timing resets shares.

Under **Speech & sound**, play the slide narration and press Mark next
when each next picture should be fully visible. Use the audio controls to
pause or seek. Marking times keeps the total fixed. The sound picker uses
the shared offline player with synthesized sounds or an embedded short clip.
The narration stays on the slide. Loop includes a final transition back to
the beginning. Play once holds the last picture by default. Playback always
ends with the containing slide.

The engine ID remains `slideshow`. New `storyVersion: 1` effects store
`images` and matching `shots` in order. Each shot can override movement,
crop, timing weight, outgoing transition and sound. The engine samples the
slide clock and reuses two bounded picture buffers and one wipe matte.

#### Optional Photo Story controls

* **Smart Fit** can fill the frame, show the entire picture on a dark
  background, or fill the unused space with a blurred copy. Choose a
  different fit on any thumbnail. The first picture sets the frame shape.
  Whole picture modes keep all four edges visible and suspend camera motion.
* For a custom move, select a thumbnail, press **Start**, zoom and drag.
  Press **End** and adjust the second view. **Reverse** in this panel
  swaps the views. **Motion** previews the move. Choosing a preset movement
  switches back to automatic framing.
* **Caption** adds up to 100 characters per picture with a position,
  background or shadow, and optional fading. Text is drawn locally.
* **Smart transitions** varies the changes by story style. A specific
  choice between two pictures takes priority.
* **Duplicate, replace & copy settings** copies a shot, swaps its image,
  or applies its visual and sound settings across the sequence. Apply to
  all preserves individual timing and caption text.
* Drag a divider below the thumbnails to move a cut between two pictures.
  Arrow keys move it by 0.05 seconds, or 0.5 with Shift. The narration
  waveform is computed locally and never saved. Silent slides and clips
  without a waveform still have the same timing controls.
* **Opening & closing** offers a fade, an opening from black and a gentle
  closing zoom. Closing is inactive during looping. A closing fade leaves
  the layer transparent.
* **Fit to slide** scales the picture times to the remaining slide length
  after the delay. Editing the duration manually cancels the fit.
  **Auto timing** restores equal shares.

Older Slideshow effects use their original looping renderer. Choose a
story style to convert an older effect. Leave Original Slideshow selected
to keep the original format.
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

### 23. Count & Calculate (`adding-items-into-area`)

Choose **Examples** in the slideshow editor to preview a lesson. Pick an
object and adjust the quantities, then use the arrows to check each step.
Choose **Free Movement** to throw items from one or more origins into an area.
Saved effects without a `lesson` open in Free Movement with their original
settings.

* `lesson.mode` supports `count`, `back`, `add`, `subtract`, `multiply`,
  `divide`, `compare`, `skip` and `fraction`. The maker labels `a` and `b` for each mode.
  Multiplication and skip counting allow up to 12 groups of 12. Other
  lessons use up to 96 objects. Division deals one at a time and places
  any remainder in a separate area.
* Choose a built-in `object` or use `custom` with a project image in
  `config.imgSrc2`. Choose a `layout` and `container`, or draw individual
  `regions` relative to the available space on the board.
* `seconds` includes the start `delay`, animation, think time (`wait`) and
  answer. The editor fits new lessons to the available slide or narration
  time. Disable `reveal` to leave the question open. The `numbers`,
  `equation`, `line` and `board` switches control the presentation.
* Built-in drawings and optional `sound` cues are generated locally.
  Sound defaults to off. Reduced-motion playback shows the final state.

#### Teaching tools and practice sets

* **Teaching tools** offers digits, English number words or both. Ten-frames
  show five cells per row and include empty slots. In Addition, turn on two
  colors to distinguish the arriving objects. Subtraction and counting
  backwards support flying away, disappearing, crossing out, fading and
  moving items into another area.
* Ask for the first or second operand in an arithmetic equation, or hide the
  middle term of a skip-counting sequence of at least three terms. For missing
  operands in division, use exact division with a unique answer.
* **Fractions** shades up to 12 equal parts of a circle, rectangle or group.
  The number of equal parts must be at least the shaded quantity.
* **Interaction & feedback** can hold playback for a correct answer. Choose
  **Try question** to preview three buttons. Incorrect answers allow retries.
  Navigation can still leave a question. Leave interaction off for automatic
  playback. The editor sidebar and exercise preview list include the solutions.
* **Generate exercises** uses the current operation and settings. Choose a
  number range, difficulty and 1–30 questions. The range covers operands and
  arithmetic results. Easy and challenge favor smaller or larger quantities.
  Combinations repeat only when the selected pool runs out. Preview or shuffle
  the set before inserting slides after the original. Each slide can be edited
  separately. Generated slides reuse visuals and voice settings without
  copying the original caption or audio tracks.

#### Teaching with a voice

Turn on **Speak numbers**. Choose an installed offline voice or select
**Add voice**, enter a name, choose the audio files together and save.
Use **Recordings** to preview or replace individual clips. The library stays
in this browser or desktop profile and is shared across projects.

* Name number files `0.wav`, `1.mp3`, `2.wav` and so on, through `144`.
  Record in any language. The name identifies the meaning of each clip.
  Each file can be up to 15 seconds and 16 MB. Decoding uses local codecs.
* For equations, use `plus`, `minus`, `times`, `divided-by`, `equals`,
  `greater-than`, `less-than` and `remainder` as filenames before the extension.
  Prompts use `how-many`, `what-is`, `which-is-greater`, `count-back` and `count-by`.
  Optional encouragement uses `count-together`, `find-answer`, `try-again`,
  `excellent` and `well-done`. Use `fraction` for the fraction prompt and
  `out-of` between the two numbers. Under Teaching tools, you can turn off
  highlighting of the item or group as the voice counts.
  The editor lists missing clips for the chosen lesson. Incomplete phrases
  stay silent to avoid reading incorrect equations.
* Select **Count aloud**, **Read equation**, **Count and read equation** or
  **Question & answer**. Think time follows the question. Turning off **Reveal
  answer** also withholds the spoken result. Adjust volume and the pause
  between clips under **Voice settings**. Applying a spoken lesson may extend
  a short slide. If the editor detects narration, **Wait for slide narration**
  starts the spoken lesson after it by default. The maker skips that initial
  wait for previews. Reopen the effect to refresh timing if narration changes.
* Recorded voices work on another computer. Applying the effect copies the
  recordings used by this lesson into the desktop project's speech folder.
  Portable exports include them. Removing a pack from the library leaves
  saved lessons intact. Keep the original files to transfer the entire pack.
* Computer voices use installed local voices only. The destination device
  needs the same voice. Timing for computer speech is estimated. Operator
  and prompt translations cover English, Spanish, French, German and Hebrew.

Other makers can use `setupVoicePacks` and `saveEffectVoice` from
[`studio/maker/voice-packs.js`](../studio/maker/voice-packs.js) with their own
vocabulary and styles. Engines can import `createEffectVoice` and
`localEffectVoices` from [`effect-media.js`](../effects/effect-media.js).
Provide an ordered list of `{ at, key, text }` cues in seconds, update with
the slide clock, pause when playback stops, reset on seek and close on disposal.

---

### 24. Reveal & Hide (`reveal`)

Use one image on a slide background or foreground layer. Reveal opens a
circle from the center over two seconds. Hide closes it to a point. For a
hole that grows outward, choose Hide and check **Erase from the center**.
Transparent areas show the layers underneath.

Drag the origin in the preview or enter percentages for `x` and `y`.
Choose a shape, soft edge, speed, delay and duration. **Reverse** switches
between Reveal and Hide. **Hide again** or **Reveal again** adds a return
after the hold. **Fit to slide** accounts for both directions, the delay,
halfway pauses and hold. Advanced settings include glow, rotation and zoom.
The effect uses the slide clock and works offline with local media.

---

### 25. Assemble & Scatter (`scattered-idea`)

Choose **Assemble** to build a picture or **Scatter** to take it apart.
**Start** and **End** show the two poses. **Reverse** retraces the same
paths in the opposite order. Drag the timeline to inspect any moment.

* Choose a preset to set the shape, motion, order and suggested duration.
  Classic Puzzle and Final Piece add a board and depth. Gradual Reveal moves
  one piece at a time. Magic Assembly floats pieces into a spiral and ends
  with sparkles. Gentle Reveal ends with a soft glow. Flying Tiles spins in
  squares, and Breaking Glass sends shards flying outward. Presets keep your
  picture, painted areas, delay, sound settings and **Fit to slide** choice.
* Choose interlocking puzzle pieces, squares, triangles, hexagons or shards.
  The piece count adapts to the layout and the painted area.
* **Reveal order** controls which pieces land first. Choose Random, Center
  outward, Outside inward, Left to right, Top to bottom or Spiral outward.
  Turn on **One piece at a time** for a strictly sequential reveal.
  **Arrive from** controls where the pieces travel from. Choose Smooth,
  Gravity & bounce, Magnetic snap, Spin, Flip, Float or Explosion.
* Use **Paint area** to move just part of a picture. Erase or undo to refine
  the selection. **Reset** and **Done** restore whole-picture movement.
* Use **Reveal last** to mark the pieces that arrive last with a gold brush.
  Touch any part of a moving piece to select it. Each brush has its own
  undo, redo and reset. In Scatter, the gold pieces leave first.
* Under **Advanced settings**, turn on puzzle board outlines or piece depth
  and soft shadows. Set **Final piece delay** to pause before the marked
  pieces arrive. With no selection, only the last piece waits. Pick a
  sparkle, soft glow or single click to finish. Reversing turns the finish
  into an opening accent and mirrors the pause.
* Set delay and duration in seconds. **Fit to slide** uses the remaining
  slide time after the delay. Duration includes the pause and finish. Very
  short durations shorten the pause to leave room for movement. The preview
  shows the effective pause times. **Keep completed picture visible** is on by
  default. Turn it off to briefly hold the picture and then fade it out.
  Fit to slide includes that extra time.
* Sound starts off. Puzzle clicks, falling pieces, breaking glass and magic
  chimes are generated locally and work in the offline player.

For a portrait reveal, choose **Final Piece**, then **Reveal last**. Brush
over the face and select **Done**. Use **Adjust pause** below the picture
to change how long the rest of the portrait stays in place before the face
appears.

Existing Scattered Idea slides retain their original playback. Editing and
applying the effect saves the new format (`assemblyVersion: 1`).

---

### 26. Color & Mood (`color-spread`)

**Single** opens by default. Pick a thumbnail to preview the effect on the
current layer. **Start** and **End** show the endpoints. **Reverse** changes
the direction. Scrub the timeline to inspect a specific moment. **Compare**
opens a draggable divider with the original on the left and the effect on
the right. For a reveal that restores the original, Compare shows the
grayscale look on the right.

* **Bring to Life** starts in grayscale and restores the picture's original
  colors. **Fading Memory** removes the colors. **Watercolor** restores
  them through a textured edge. These use the colors in the source file.
* Try **Golden Sunset**, **Moonlight**, **Old Photograph**, **Dream** or
  **Dramatic** for a different atmosphere. Adjust **Strength** to blend
  the look with the original picture.
* **Day to Night** cools the picture, deepens the shadows and darkens the
  sky. Use **Reverse** for sunrise. Choose **Top edge** for a change that
  travels down from the sky.
* **Keep Color** opens the brush. Paint an object to keep its color while
  the rest becomes grayscale. With other looks, **Paint area** limits the
  effect to the painted area. Use **Erase**, **Undo**, **Redo** or **Reset**
  to refine the selection, then choose **Done**.
* **Replace Color** lets you sample a color from the original picture or
  choose the **From** swatch. Set **To** to the new color. Increase **Color
  range** to include more shades. **Custom Tint** applies one color across
  the whole picture or painted area.
* To change just one object, choose **Paint area → Auto select** or
  **Replace Color → Select object**. Click inside the object, adjust
  **Color range**, then choose **Use selection**. The connected area
  replaces the previous selection. Refine it with **Paint** and **Erase**,
  or undo the change. The slide saves the selection for offline playback.
* **Set points** allows up to eight simultaneous starting points. Click to
  add, drag to move, and select **Done** to play. You can also spread from
  the center or any edge. Combine Smooth, Watercolor, Flowing ink, Smoke or
  Soft waves with warm, cool or soft white light.
* Choose **Spread from → Drawn path** and trace a line on the picture.
  The color follows the line before spreading to the surrounding area.
  Paint a selection to limit the spread to an object such as a river.
* **Journey** blends two to six looks over one duration. The initial
  sequence is Morning → Golden Sunset → Moonlight. Change any step using
  its menu, add a mood or remove a step with the × button.
* **Continuous** repeats a warm and cool cycle, color and grayscale,
  gentle brightness or two moods you choose. **Cycle length** controls a
  full round trip. **Keep playing until slide ends** starts checked. Turn
  it off to enter a manual duration.
* Under **Advanced settings**, drag **Vignette** left to darken the edges
  or right to brighten them. Adjust softness, then choose **Move vignette
  center** and drag on the photo. Reset returns the center to the middle.
* **My presets** saves a named look on this device. Loading a look keeps
  the current picture, painted selection, spread origins, path and slide
  timing. Export and import a JSON preset to move a look between devices
  or editors. An exported slideshow includes the actual effect settings
  and plays without the preset file.
* **Fit to slide** uses the remaining slide time after the delay. **Keep
  final appearance** is on by default. Turning it off briefly holds the
  final look, then returns to the starting look. Fit includes the return.

Playback and export work offline. Saved Color Spread slides use their
original renderer. Editing an old effect opens Custom Tint. Applying the
edit saves the new format (`moodVersion: 1`).

---

### 27. Travel & Routes (`travel`)

Open **Paths & Guided Motion**, choose a traveler, click a starting point
and destination on the layer image, then press **Play**. The first click
replaces the sample trip. Additional clicks add stops. Drag numbered points
or use the arrow keys to move the selected stop. Use **Draw** for a freehand
route and click along the stroke to add stops. **Undo** restores the prior
route. **Reverse** retraces the same path with each pause attached to its
original location.

**Journey presets** includes World Tour, Road Trip, Treasure Hunt, Space
Adventure and Walking Tour. A preset sets the default traveler, trail,
camera and arrival animation while keeping existing stops and their
individual settings. Use **Insert stop** and click the route to add a
destination. Choose **Bend** and drag the line to reshape a section.
**Reset bends** restores the selected path style. Undo and Redo work on
route edits.

Select a numbered stop and open **Stop settings**. Choose the traveler
for the next section, choose Bounce, Glow or Pulse on arrival, or attach
a recording. For example, select a ship for the first section and an
airplane for the next one. The small vehicle icons between stops appear
only during editing. Sections keep their vehicles in both directions.

Use **Import audio** in the desktop editor for an MP3, WAV, OGG, M4A, AAC
or FLAC file. Listen previews one clip. Replay plays the trip with announcements.
An announcement plays upon reaching the stop, including on the return
journey. Its duration counts toward the pause. Increase Duration if the
editor warns that pauses have been shortened.

* The built-in airplane and rocket use flight arcs. The car uses straight
  sections. The ship, train, bicycle and walker use smooth paths. Picture
  accepts a local traveler image (`imgSrc2`). A transparent picture facing
  right works best when Turn with the route is on.
* Use solid, dotted, dashed, glowing or footprint trails, or hide the trail.
  Draw trail as you go is on by default. Pin, flag and circle markers can
  have place names. Set the marker to None to use names alone.
* **Follow with camera** zooms and pans during playback and returns to the
  full view at the end. Advanced settings control the zoom-in and zoom-out
  durations in seconds. Editing always shows the whole route.
* **Animate the traveler** adds wheel motion, walking legs, contrails,
  a ship's wake and a rocket flame. Turn it off for a still icon that
  moves along the route.
* **Return to the start** uses the same duration for the complete trip
  including the return and any wait before turning around.
* New trips use narration plus two seconds, or the available slide time for
  a silent slide. Speed adjusts the total duration. **Fit to slide** uses
  the time remaining after Delay. Keep completed route visible is on by
  default. Turning it off restores the original image after arrival.
* The route can have 16 stops. Positions in `points` use normalized `x` and
  `y`. Freehand bends have `via: true`. Each stop can have a `label` and a
  `pause` in seconds. Excessive pauses scale down to leave time for travel.
  Each `bend` stores a point on the incoming curve. A section's `vehicle`
  is stored on its earlier stop in the original point order. Recordings
  use project-relative `audio/` paths.
* Engine, airplane, footstep and arrival sounds are synthesized locally.
  Sound defaults to Off. No map service or network is needed. The traveler
  follows the author's path, with no automatic road or place lookup.

---

### 28. Depth & Parallax (`depth`)

Choose **Camera & Image → Depth & Parallax**. Start with **Gentle Drift**,
**Push In**, **Pull Back**, **Floating** or **Fly Through**. Use **Play** to
preview and **Start**, **End** and **Reverse** to check the two poses.
**Cinematic** adds **Portrait**, **Landscape**, **Dreamy**, **Dramatic**
and **Slow Discovery**. Presets keep the timing, focus point and brush work.
Press **Hold for original** with the mouse, touch, Space or Enter to compare.
Release to continue from the same position.

* Choose a horizontal, vertical, diagonal or zoom direction. Drag on the picture
  for a custom angle. **Depth strength** sets the amount of movement.
  The camera crops a small margin automatically to protect the edges.
* Click **Set focus** and then the subject. The selected layer stays
  steady during a pan. Zoom uses the point as its center. **Soften
  distant areas** blurs layers behind that subject. **Center** resets it.
* In **Advanced**, choose a straight path, a gentle arc or an orbit.
  **Lock horizon** steadies the far region while nearer details move.
  It takes priority over the selected pan focus. Use **Traveling focus**
  to move sharpness from near to far or far to near. Adjust **Focus blur**
  to change the strength. **Reverse** also reverses the focus change.
* **Duration** is one pass. It defaults to speech plus two seconds or
  the slide length for a silent slide. **Back and forth until slide ends**
  previews a round trip and repeats during playback. Turn it off to hold
  the last pose. Reduced motion uses a static frame.
* **Smart depth correction** smooths small estimation errors automatically.
  In **Advanced → Edit depth**, paint near (orange), middle (green) or
  far (blue). Paint **Protect subject** (pink) over an entire face or object
  to keep each connected area at one depth. **Restore** removes depth and
  protection strokes under the brush. **Undo**
  reverses one stroke and **Reset** removes all corrections.
  **Recalculate** replaces the estimate and clears edits.
* A new background effect moves plain foreground pictures with the camera.
  When eligible pictures are present, **Sync foreground pictures** lets you
  turn this off or enable it for an older slide. Text, linked pictures and
  pictures with their own effects keep their independent behavior.
  For independent movement, apply an effect to each picture and choose
  **Far**, **Middle** or **Near** to move a whole picture at one depth.

The editor runs the bundled model in a local worker and saves relative
depth in `depthMap` plus optional `edits` and `protection` masks. Each grid
is at most 160 × 160. Playback uses a smooth depth field or three cached
planes when the browser restricts pixel access. It needs no model or network.
The editor provides a simple estimate if WebAssembly cannot run.
A single photo cannot show what was behind an object, so use a lower
strength if stretched edges appear. Reopen the effect after replacing a
linked picture to calculate depth for the new image.

### 29. Reflections & Mirrors (`reflections`)

Open **Flow & Distortion → Reflections & Mirrors**. Drag the dashed line
to the edge of a lake, floor or mirror and adjust **Reflection strength**.
Drag either end to tilt the line. Arrow keys nudge the line and Shift makes larger adjustments.
Each pose can have its own tilt. **Center line** also resets the tilt.

* **Water Reflection** creates moving ripples. **Wet Pavement** adds
  broken streaks and a darker, textured surface.
* **Shiny Floor** fades a reflection with distance. Use **Advanced →
  Fit whole picture** to keep a cutout intact above its reflection.
  Foreground pictures start with this option enabled.
  **Find floor automatically** uses the lowest visible part of a transparent
  cutout for a level floor below it. If detection fails, place the line by hand.
* **Mirror** precisely reverses one side of the picture across the line.
  Choose the side that receives the reflection in **Advanced**.
* **Kaleidoscope** mirrors rotating wedges. Drag the center and choose
  6, 8, 10, 12 or 16 segments in **Advanced**.
* **Start** and **End** set the position and strength for each pose.
  Editing End turns on animation. **Reverse** swaps the poses and reverses
  the waves or rotation. Mirror and Shiny Floor start still. Move the line
  between poses or increase **Wave intensity** to animate them.
* Adjust **Fade with distance**, **Perspective**, **Wave intensity** and
  the speed control for the surface styles. A speed of zero freezes the pattern.
* Choose **Reflection brush** below **Reflection strength** to paint a lake or puddle.
  The first Paint stroke limits the reflection to your selection. Starting
  with Erase keeps everything except the erased area. Undo reverses a stroke,
  Reset restores the whole area and Done hides the green guide.
* **Soft edges** feathers the selection and reflection boundaries. **Blur
  with distance** keeps details sharp near the line. Choose a **Reflection
  tint** or pick a custom color. Water and pavement also offer **Water sparkles**.
* **Seamless loop** matches the surface at the ends of each pass. With
  animated poses a full round trip takes twice the duration.
* **Duration** controls one pass. New effects start at speech length plus
  two seconds, or the slide length for a silent slide. **Keep playing until
  slide ends** repeats movement between the two poses while the surface
  keeps moving. Turn it off to hold the last frame after one pass.

The effect works on backgrounds and foregrounds. The player uses the
existing picture and saved settings. It needs no external assets or network.

### 30. Pulse & Rhythm (`pulses`)

Under **Focus & Emphasis**, select Heartbeat (default), Breathing, Rhythmic Bounce,
Elastic Pop, Energy Pulse or Sound Waves. Drag the center, then choose End to
set a second point. Reverse swaps the path and any separate intensity values.
The wave styles have a color control in Advanced.

| Setting | Behavior |
| --- | --- |
| Intensity and size | 0–100% and 5–100%. Heartbeat starts at 58% and 55%. |
| Seconds per pulse | 0.35–12 seconds. Heartbeat defaults to 0.94 with two beats. |
| Sync to audio | Off by default. Select speech, another slide track or background music. Advanced sensitivity ranges from 25% to 200%. |
| Start delay and duration | Starts immediately by default. Duration defaults to speech plus two seconds, otherwise slide time or six seconds. |
| Keep playing until slide ends | On by default. Each pass travels in the opposite direction. When off, the original image returns after one pass. |

**Tap tempo** sets the interval from successive taps. The median of up to six
recent intervals helps ignore an uneven tap. A three-second break starts over.
Use the seconds field for slower rhythms.

**Pulse Brush** limits motion to the painted part of the image. Paint, erase,
undo or reset, then choose Done. The first stroke on a stationary pulse places
its center. The painted area stays on the picture when the center moves.
Replacing a picture clears its masks.

**Add Pulse** creates another independent center. Select a numbered point or
use the list to edit its path, style, intensity, size, color and painted area.
Up to five pulses share the audio, interval, delay and duration. Unpainted
image movements in a group use soft circular areas. Together starts all pulses
at once. Alternately offsets every other pulse by half a cycle. One after
another spaces the pulses evenly across a cycle.

When sync is on, Advanced offers Speech for syllables, Music for general
dynamics and Strong beats only for accented hits. Adjust timing up to 500 ms
earlier or later. Continue gently during silence is optional and follows the
manual cycle. Otherwise each pulse rests after its sound ends.

The maker refreshes analysis on reopening. Desktop preview, saving and JSON
download reread the selected local files even if their names and lengths are
unchanged. Re-export a portable slideshow after replacing its audio. Silent
or unsupported audio and tracks over 30 minutes use manual timing. Classic
Pulses retain their playback until a new style is selected. Single-pulse
configurations remain compatible with `pulseVersion: 1`.

### 31. Particles & Energy (`focus-formation`)

Choose **Particles & Dispersion → Particles & Energy**. Gather and Scatter
bring particles in or send them out. Orbit follows two tilted rings. Vortex
spirals inward, and Reverse makes it spiral out. Floating creates gentle
drifting motion. Shape Formation assembles a heart, star, circle, butterfly
or infinity sign, holds the outline and then disperses it. You can also
draw a shape or trace the outline of an image.

1. Choose a movement and particle. The defaults are Gather and glowing orbs.
   Stars, diamonds, sparks and bubbles are built in. **My picture** uses a
   second project image, ideally a transparent PNG.
2. Drag the center or choose **End** to move it along a path. **Reverse**
   reverses both the path and the particle motion.
3. Use **Particle Brush** to confine the particles to painted parts of the
   image. Undo restores the previous stroke. Reset removes the restriction.
   The mask stays on the picture as the particle center moves.
4. **Sync to audio** uses the same offline analysis as Pulse & Rhythm. Choose
   speech, music or strong beats in Advanced. Sound changes brightness, size
   and spread. The original colors of custom pictures stay intact.
   Turn on **Burst on strong beats** for short sprays of particles. In
   Speech mode the same option responds to louder speech accents.
5. Under **Shape Formation**, choose **Draw your own**, draw one or more
   strokes on the picture and select **Done**. **Undo stroke** removes the
   last stroke. **Image outline** traces the slide image or a local file.
   A transparent PNG or a subject against a plain contrasting background
   works best. The effect saves up to 240 outline samples, so the original
   outline file is unnecessary during playback.
6. **Hold (seconds)** sets how long the assembled shape stays together within
   a cycle, up to 90% of the duration. **Hold shape until slide ends** keeps
   this source assembled even after other sources finish their repeats.
7. **Add Source** creates another group of particles. Click its numbered
   center or choose it from the source list to edit its style, position,
   path, shape, brush region and motion. Up to five sources share the
   duration, repeat settings, audio track and custom particle picture.
8. In **Advanced**, adjust **Light trails** and **Twinkle**. Open **Natural
   motion** for wind, gravity, acceleration and turbulence. **Reset motion**
   clears those four controls on the selected source.

| Control | Default and range |
| --- | --- |
| Duration | One cycle takes narration plus two seconds, otherwise the slide length or six seconds. |
| Keep playing until slide ends | On. Turn it off to play 1–20 cycles after an optional start delay. |
| Intensity, glow and spread | 80%, 70% and 60%. Use Advanced for glow and spread. |
| Colors | A two-color blend, a single color or rainbow. For pictures the color controls affect the glow. |
| Amount and size | 8–96 requested per source and 5–100% size. Sources share a limit of 96 particles plus up to 24 burst sparks. |
| Light trails and twinkle | 0% and 20%. Both range from 0 to 100%. |
| Natural motion | Off. Wind, gravity and acceleration range from −100 to 100%. Turbulence ranges from 0 to 100%. |

The maker writes `energyVersion: 1`. Unversioned Focus Formation configurations
use the original renderer and controls until a new preset is chosen. Existing
`scattered-orbs` slides still use their original editor and engine. Choose
Scatter in the combined editor to create a new outward animation. Both engine
IDs remain available to desktop, web and portable playback.

### 32. Magnify & Explore (`magnify`)

Open **Focus & Emphasis → Magnify & Explore**. Choose a picture or use the
linked layer, pick a lens preset, position the lens and press **Play**.
The numbered stops and dotted route appear only in the editor.

* **Detective** starts with a classic handle at 2.4×. **Explorer** uses
  glass, **Microscope** adds stronger focus, and **Clean Focus** hides the
  border. **Magic Lens** starts at 1× with a second picture inside the lens.
  The default view centers the second picture and crops it to fit.
  Choose **Align pictures** to see both at half opacity. Drag the second
  picture or nudge it with the arrow keys, adjust its scale and choose
  **Done**. Reset restores the original centered crop.
* Choose **Start** or **End** and drag a stop, click its new position, or
  use the arrow keys on the preview. **Reverse** flips the route. **Stay in
  one place** uses just the first position and keeps the route for later.
* **+ Stop** inserts a waypoint on the selected section. **Draw path**
  replaces that section with the line you trace. **Straighten** removes
  its bends. The editor supports 24 stops and 96 intermediate samples per
  section. The renderer follows distance along each line and eases into
  the next stop.
* **Sync to speech** plays local narration. Mark each arrival while
  listening, or choose a stop and enter its time from the start of the slide.
  **Auto timing** removes marks. Without marks, the effect divides the
  available time between legs and briefly holds the final position.
* In the slide editor, new motion uses speech plus two seconds up to the
  slide length, or the slide duration without speech. The standalone
  fallback is six seconds. Start delay is separate.
* **Advanced settings** controls circle, oval, rectangle or rounded
  rectangle, the border, dimming, blur, arrival pauses and entrance or
  exit. By default the lens expands in and remains visible after moving.

* Select a stop and open its **Stop settings** to change magnification,
  lens size, pause or speed to the next stop. Zoom and size change smoothly
  as the lens moves. Slow and Fast redistribute travel time between fixed
  arrivals. Pauses shorten to fit. **Use shared settings** resets that stop.
* Under **Floating & extra lenses**, turn on **Float the main lens** and
  drag **F** to show the magnified view beside the subject. A line connects
  it to the moving source. **+ Pin a lens** adds up to two stationary views.
  Drag **P1** or **P2** and set each view's size and magnification.
* Under **Advanced settings**, adjust **Soft edges** to blend the lens into
  the picture or turn on **Realistic glass** for refraction, reflections
  and a shadow. Both options start off.
* With local narration, **Suggest times from speech** looks for pauses
  between phrases and fills open arrival times. Listen to review, edit any
  time or choose **Undo suggestions**. Existing manual marks stay in place.
  Only the resulting times are saved. No audio is uploaded.

The engine stores project-relative `imgSrc`, optional `imgSrc2`, and
normalized `points`. Each destination can have a `via` path and an
arrival `at` in seconds after the delay. The recording stays on the slide.
Optional point fields are `zoom`, `size`, `pause` and outgoing `speed`.
Optional `floatAt`, `pins`, `align`, `feather` and `optics` settings leave
earlier effects unchanged when absent.
Magnification ranges from 1× to 8×. Lens size is 12–85% of the shorter
picture dimension. Cached detail and background buffers plus the output
stay below 2,073,600 pixels per instance. The engine uses the slide clock,
renders at up to 30 fps, and presents a fixed lens for reduced motion.

### 33. Puppet & Pose (`puppet`)

Open **Camera & Image → Puppet & Pose** on a background or foreground
picture. Choose **Edit pins**. Drag the blue fixed pin to a shoulder or
elbow and the gold moving pin to the hand. Choose **Wave** and press
**Play**. Use smaller gestures on photographs to avoid stretching the
background. Transparent artwork gives a limb room to move.

* **+ Fixed** and **+ Moving** place additional pins with a click. A new
  moving pin uses the nearest fixed pin as its joint. Select a pin by
  number or on the picture. Arrow keys nudge it, Shift increases the step.
* **Wave**, **Nod**, **Breathe**, **Bounce**, **Flap** and **Wag** set
  the selected pin's movement and the shared cycle time. **Undo** restores
  the previous edit.
* **Start**, **End** and **+ Pose** let you drag moving pins at different
  points in the gesture. **Reverse** reverses the order. **Record** captures
  one drag of a gold pin, including its timing, as editable poses. The other
  pins keep their motion sampled along the new timeline.
* **Smart Brush** limits deformation to a selection. Paint down the center
  of the moving area, then erase any overspill. Turn off color following for
  a plain brush. **Clear** restores full-picture influence.
* **Advanced settings** lets you choose the joint, rotate a pose, change
  the reach of the selected pin and adjust easing, flexibility and
  follow-through. **Movement** scales the gesture during playback.
* **Sync to audio** analyzes a local speech or music track in the editor.
  Its energy controls the strength of the movement. Only the rhythm map
  and track settings are saved. The player uses the slide clock and
  existing audio, with no second soundtrack or online service.
* **Once** uses the duration and holds the end pose. **Repeat** restarts
  each cycle. **Ping-pong** returns to the start during the second half
  of each cycle. Both cycle modes default to playing until slide end.
  Turn that option off for a fixed duration. Delay is separate.

#### Optional Puppet & Pose tools

* Select a gold pin, open **Smart joints & pin motion**, choose **+ Smart
  joint**, then click the elbow or knee. The blue pin is the shoulder or
  hip. Drag the gold tip in **End** or another pose. The purple joint
  bends automatically, keeping both limb lengths in picture pixels.
  Drag the purple point in **Edit pins** to adjust it. **Flip bend**
  changes which way the joint bends. Unreachable targets stop at full
  extension or the closest possible fold.
* **Mirror movement** adds a green copy across the vertical center of the
  picture. Its motion, speed and delay follow the original. Reposition
  its pins in **Edit pins**, or **Unlink movement** for independent edits.
  Each purple joint and each new mirrored pin counts toward the 12-pin
  limit.
* **Pin speed** and **Pin delay** control each independent moving pin.
  Delay is in seconds after the effect starts. In Once, a slower or
  delayed pin can finish later than the base duration if the slide
  has time. In Repeat and Ping-pong the shared playback window still
  applies.
* **Ghost preview** overlays the previous pose while editing. The ghost
  stays out of the saved animation. Under **Smart Brush**, **Protect**
  marks areas in red. Those pixels retain the original picture even
  when another part passes over them. Erase and Clear affect both colors.
* Choose a pose, then expand **Pose timing** in Playback. The hold is
  in seconds at normal pin speed. Remaining travel time is distributed
  by the relative speeds of the outgoing movements. Long holds shorten
  proportionally to leave time to move. Recording a new gesture creates
  a fresh timeline.
* In **Repeat**, **Seamless loop** uses part of the cycle to ease from
  the end pose back to the start. Ping-pong already travels back.
* **Puppet templates** saves up to 24 named pin arrangements and
  movements in the local editor profile. Applying a template preserves
  the current picture, audio settings and painted areas. Drag pins to
  fit the new picture, or choose **Undo** to restore the previous motion.
  Playback uses the slide's saved settings independently of the library.

Optional pin fields are `bend`, `flip`, `mirror`, `rate` and `delay`.
The optional `timing` array follows pose order, `seamless` enables the
return leg and `protect` uses the same binary grid format as `mask`.
Existing effects without these fields keep their previous timing and
deformation.

The default is Wave with two pins, a 1.25-second ping-pong cycle and no
audio sync. The initial timed window uses speech plus two seconds up to
the slide length, or the slide length without speech. Standalone default
duration is six seconds.

The renderer uses up to 12 normalized pins, 32 poses and an 80 × 80
triangular grid. Each moving pin stores a radius and a joint index. Each
pose stores relative offsets and rotation in degrees. A brush mask uses
81 rows of 81 binary digits. The picture is sampled once. Rendering uses
cached pixels, alpha-aware interpolation and a coarser Canvas fallback
when pixel reads are unavailable. Pictures use at most 505,000 output
pixels, or 285,000 for more than five moving pins at load time. The
engine targets 30 fps and leaves the original picture still for reduced
motion.

## Part 2: Advanced Transition Entries Covered Here (7)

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

### 6. Wipe & Compare
Choose **Advanced Transitions → Wipes → Wipe & Compare** on the incoming
slide. Use Replay or let playback advance automatically. Manual Next skips
the transition. The `wipe-compare` engine uses the two slides directly and
shares the effect's styles, drawn paths, motion curves, adjustable origins
and pause position. The preview shows still pictures from the two slides
when available, with sample scenes as a fallback.
Reverse changes the movement and the transition always ends on the incoming slide.

### 7. Slide & Push
Open **Advanced Transitions → Cinematic → Slide & Push** on the incoming
slide. All nine styles share the effect renderer. Advanced includes paths,
camera movement, motion blur and sound. Choose Replay to see the slide
pictures and hear any selected sound. Travel always ends on the incoming slide.
Automatic playback runs the transition. Manual Next skips it.
