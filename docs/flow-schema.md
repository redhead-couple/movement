# Movement: `flow.json` Schema V2

This document describes the `flow.json` schema v2 used to serialize and load slideshow content across Movement.

## Architectural Duality: Builder Export vs Runtime Hydration

The `flow.json` schema operates under strict normalization principles. The authoring environment (`studio/editor/json-maker-logic.js`) builds the payload, and the shared runtime (`studio/player/player-runtime.js`) normalizes it upon parsing.

### Asset Pathing Rule
- **Builder Export:** Must use strictly relative paths or localized absolute paths. Media assets generated specifically for a project should assume an `img/`, `audio/`, or `speech/` prefix structure whenever possible, but this is conventionally mapped dynamically.
- **Runtime Hydration:** The runtime normalizer intercept checks if paths are fully qualified (`http://`, `data:`, `blob:`, or root `/`). If a path is localized (e.g., `img/bg.jpg`), it automatically prepends `PROJECT_BASE` or structural offsets defined in `PLAYER_BOOTSTRAP`.

---

## Schema V2 Specification

The following TypeScript syntax defines the strictly enforced data structures of the V2 schema.

```typescript
interface FlowSchemaV2 {
    /** Reserved identifier enforcing the version parser. Must be `2` for V2 runtime. */
    schemaVersion: 2;

    /** Global slideshow title */
    title: string;

    /** Optional short summary of the presentation */
    description?: string;

    /** Universal visibility boolean flag for global feed routing */
    isPublished?: boolean;

    /** Default duration in seconds to assign unconfigured slides */
    defaultBeatSeconds?: number;

    /** Optional opening splash screen image path */
    openingImage?: string;

    /** Array of ambient global audio loops to play beneath the presentation */
    globalAudioLayers: GlobalAudioLayer[];

    /** Array of sequential slide configurations */
    slides: Slide[];
}
```

### Slides

```typescript
interface Slide {
    /** The rich-text or plaintext body for the slide's caption/content */
    text: string;

    /** Fixed duration in seconds. A positive value takes precedence over afterSpeechSeconds.
     * A shorter override stops remaining slide audio; a longer one holds after speech.
     */
    seconds?: number;

    /** Nonnegative delay after speech ends, including zero for immediate advance.
     * Without speech (audioLayers[0].src), this is the entire slide duration.
     * Omit both timing fields for Auto, which waits 0.8 seconds after speech
     * or shows a slide without speech for 5 seconds. Other audio does not set timing.
     */
    afterSpeechSeconds?: number;

    /** Fallback string identifier for the transition type */
    transition: string;

    /** The definitive Advanced Transition configuration object */
    transitionDraft: TransitionDraft | null;

    /** Background rendering plane */
    background: BackgroundPlane;

    /** Stacked layers for visual effects and static overlays */
    foregroundLayers: ForegroundPlane[];

    /** Slide-specific audio clips triggered when the slide becomes active */
    audioLayers: AudioLayer[];
}
```

### Visual Rendering Planes

```typescript
interface BackgroundPlane {
    /** URI for the background image asset. */
    src: string | null;

    /** Base effect engine applied to the background */
    effect: EngineConfiguration | null;
}

interface ForegroundPlane {
    /** Developer-defined name of the foreground layer */
    name: string;

    /** Overlay or effect image asset */
    src: string | null;

    /** Dedicated effect engine attached to this foreground canvas */
    effect: EngineConfiguration | null;
}
```

### Engine Configuration API

```typescript
interface EngineConfiguration {
    /** File-base name of the engine executing this effect (e.g., "zoom") */
    engine: string;

    /** An arbitrary dictionary of parameters mapped to the specific engine */
    config: Record<string, any>;
}
```

### Audio Layers

```typescript
interface AudioLayer {
    /** Reference name for the clip */
    name: string;

    /** The URI of the audio file */
    src: string | null;

    /** Volume intensity mapping from `0.0` to `1.0` */
    volume: number;
}

interface GlobalAudioLayer extends AudioLayer {
    /** If true, the loop applies to all slides. Automatically injected */
    allSlides?: boolean;

    /** Index (1-based) slide to begin playing this audio. Default 1 */
    startSlide?: number;

    /** Optional index to truncate playback. */
    endSlide?: number;

    /** True to loop endlessly, false to play once. Default true */
    loop?: boolean;
}
```

### Transition Drafts

The V2 schema abstracts advanced custom transitions off the legacy `transition` string variable into a robust schema format.

```typescript
interface TransitionDraft {
    /** Draft schema version */
    version: number;

    /** Whether the draft is active, or the system should use the fallback string */
    enabled: boolean;

    name: string;

    /** Target path string routing to transitions/ (e.g. "soft-wipe") */
    engine: string;

    direction: 'left' | 'right' | 'up' | 'down' | string;
    duration: number;
    easing: string;
    intensity: number;

    /** Additional dynamic configurations per engine */
    [key: string]: any;
}
```

---

## Migration Matrix: Schema V1 → Schema V2

If maintaining legacy systems or writing converters, observe these property transformations:

| Legacy Field (v1) | Shared Runtime Field (v2) | Migration Note |
|---|---|---|
| `slide.bgEffect` | `slide.background.effect` | Map engine configs directly. |
| `slide.background` (string) | `slide.background.src` (string) | Convert root string properties into object properties. |
| `slide.fgEffect` | `slide.foregroundLayers[0].effect` | Array hydration required. |
| `slide.foreground` (string) | `slide.foregroundLayers[0].src` (string) | Array hydration required. |
| `slide.speech` (string) | `slide.audioLayers[0].src` (string) | Audio is now an array structure. |
| N/A | `slide.transitionDraft` | Advanced configs replace raw strings. |


## Native Foreground text (optional schema-v2 extension)

Foreground arrays may contain text alongside existing image/effect entries. A missing
kind retains the existing image/effect behavior. A text layer has kind: "text";
it is not an effect engine. Array order is back to front. Existing slide.text
captions and slide.textLinks below-stage navigation remain unchanged.

Example text entry:

~~~json
{
  "kind": "text",
  "name": "Sail label",
  "text": "Main sail\nמפרש ראשי",
  "layout": { "x": 10, "y": 15, "width": 40 },
  "style": {
    "fontSize": 40,
    "fontFamily": "sans",
    "fontWeight": "normal",
    "italic": false,
    "underline": false,
    "color": "#ffffff",
    "align": "start",
    "direction": "auto",
    "backgroundColor": null
  },
  "timing": { "startDelay": 0, "duration": null, "fadeIn": 0, "fadeOut": 0 },
  "link": { "type": "slide", "slideId": "slide-target-id" }
}
~~~

- link is optional and follows the existing interactive-link contract. New text
  does not create slide IDs unless an internal link is added. No migration runs
  when an old project is opened.
- text is plain Unicode, limited to 4000 UTF-16 code units. Newlines and spaces
  are preserved; long words wrap inside the text box. HTML is never executed.
- x/y are top-left percentages of the displayed stage (-100 through 200); width
  is a percentage (1 through 200). Offstage content is clipped by the player.
  Font size is 8 through 300 design pixels at a 1000px-wide stage and scales
  proportionally with the stage. Text height is automatic. Explicit RTL/LTR and
  auto paragraph direction are supported independently of start/center/end alignment.
- Colors accept six-digit hex values only. A null background is transparent.
  fontFamily accepts sans (Arial/Helvetica), serif (Georgia/Times/Arial), mono
  (Courier New/Courier), or system (system-ui/Apple/Segoe UI), with generic safe
  fallbacks. Unknown/missing values default to sans. fontWeight is normal or bold
  (default normal); italic and underline are strict booleans (default false).
  These style fields are layer defaults. Optional validated runs override only
  fontSize/fontWeight/italic/underline for individual characters (see below).
  Defaults and runs survive save/import/export through the shared text module.
  Fonts are local, not embedded or
  downloaded. Substitution and line wrapping may differ on Windows, Mac and
  portable playback; no exact font metric parity is promised. Arbitrary font
  URLs, custom font assets and HTML/CSS input are unsupported.
- Times are seconds. Delay and duration are clamped to 0..86400; fades to 0..60.
  Null duration means through slide end. Zero duration is never shown. Fades are
  contained within the visibility interval and may overlap; the smaller opacity
  wins. An unknown narration duration cannot provide a predicted end fade.
- Playback starts the text clock with slide timing. Auto follows narration through
  its end. After speech continues the clock for the specified delay and includes
  it in the slide-end fade. Fixed duration and slides without narration use the
  slide timer. Navigation clears the old clock. Pause
  freezes text, while Resume restarts the slide as the existing player does.
- Slides containing native text preserve the background image aspect ratio,
  background effect canvas ratio, or 16:9 without a visual background. The visual
  text workspace and local/portable player fit that stage into available space.
  Image-only slides retain their existing player layout behavior. Selection
  borders, handles and editing history are transient editor UI, never flow data.
- Editor thumbnails and the visual workspace show every text layer regardless of delay. Use
  Play Slideshow/Play from Current Slide for timing and image effects.
- Text link hit areas are the text box including its optional background. Hidden
  boxes are not interactive or tab stops. Layer order and image opacity masks
  govern occlusion; unsupported effect geometry keeps the existing conservative
  link restrictions. Text is never passed through a canvas alpha-mask readback.
- Existing schema-v2 editors/players do not support this extension: an old player
  omits text and saving in an old editor may remove it. Keep backups and use the
  updated editor. Re-export portable HTML to include the updated shared renderer.

### Optional inline text runs

Native text layers may add a runs array while retaining their authoritative plain
text string. Example (other layer fields omitted):

~~~json
{
  "kind": "text",
  "text": "Hello שלום",
  "runs": [
    { "text": "Hello ", "fontSize": 40, "fontWeight": "normal", "italic": false, "underline": false },
    { "text": "שלום", "fontSize": 64, "fontWeight": "bold", "italic": true, "underline": false }
  ]
}
~~~

- Concatenated run text must exactly equal text, including whitespace, newlines
  and Unicode. At most 4000 UTF-16 units and 4000 runs are accepted. Malformed
  arrays or mismatched coverage fall back to the plain text, never replace it.
- Each normalized run contains only text, fontSize (8..300 design pixels),
  fontWeight (normal/bold), italic and underline (booleans). Missing or invalid
  mark values inherit validated layer defaults. Adjacent identical runs merge;
  empty runs are removed. Unknown properties, HTML, URLs, handlers and arbitrary
  CSS are never used. Run strings are rendered with textContent into safe spans.
- Font size is absolute in the same 1000px-wide design space as the layer size.
  Corner scaling multiplies all run sizes and the base size by one common factor,
  constrained so every size remains 8..300; relative sizes remain unchanged.
  Width-only resizing changes wrapping, not sizes.
- Family, color, alignment, direction, background, position, timing and optional
  link remain layer-level. No per-run links or font downloads are supported.
  Existing clickable-layer underlining remains a whole-link affordance.
- Plain legacy layers need no runs and retain their defaults. On editing, the
  structured runs are generated as needed. A previous native-text player can
  still show the text string without partial formatting; saving in an earlier
  editor may discard runs. Use this source and re-export portable presentations.
- The editor uses a transient contenteditable DOM, never stored HTML. Paste/copy
  use plain text. Browser-inserted input is reconciled back to the bounded model;
  only supported marks survive. Run-aware save/reopen, preview, player and both
  exporters share MovementText.normalize and MovementText.mount.
