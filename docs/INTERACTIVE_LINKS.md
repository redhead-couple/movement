# Interactive links — local implementation, not released

Source version: `0.1.0-alpha.8` on Windows / Electron `43.2.0`. No dependency,
version, effect-engine, distribution, deployment or original-project changes.
Existing image/audio fixes and the uncommitted Frame Animation / Transform /
registry changes were preserved.

## Release-note draft

Creators can add separate clickable text labels and optional links to foreground
images. Destinations are another slide in the same presentation or an absolute
HTTP/HTTPS address. Internal links retain their target when slides are reordered.
External links pause playback and open separately. Links work in the local
player and newly exported portable HTML.

## How to use

1. Open a slide. Under **Clickable Text**, click **+ Add Text Link**, then enter
   **Link text**. For an existing image, click **Add link** in its **Foreground Layer**.
2. Choose **Slide in this presentation** and select **Target slide** by its
   number/text, or choose **Website (HTTP/HTTPS)** and enter **Website address**.
3. Save, then use **Play Slideshow** or **Play from Current Slide**. Editor
   selection and editing never follow these links. Tab focuses a link; Enter or
   Space activates it. Image links have a visible focus outline.
4. Existing links appear as a compact summary with **Edit** and **Remove**.
   **Edit** opens the settings; **Done** collapses them. Warnings remain visible
   when collapsed. Use **Remove** to clear an action. **Delete text item** removes a separate
   text label entirely. Ordinary Slide Text is never turned into a link.

External destinations require a connection. Internal navigation works offline.
Returning from the browser does not resume playback. **Resume uses Movement's
existing behavior: it restarts the current slide**, including its audio/effects;
it does not continue an animated effect at its previous frame.

## Optional schema-v2 fields and compatibility

The schema version remains 2. Only projects using these features acquire their
optional fields:

```json
{
  "id": "slide-<uuid>",
  "textLinks": [{"label": "Continue", "link": {"type": "slide", "slideId": "slide-<target-uuid>"}}],
  "foregroundLayers": [{
    "name": "Website image", "src": "image.png", "effect": null,
    "link": {"type": "url", "url": "https://example.com/"}
  }]
}
```

- IDs are assigned to slides without IDs when the first internal link is added.
  Simply opening an old project does not assign IDs. Existing IDs are retained.
  Reordering keeps IDs; duplicating a slide creates a new ID and retains its
  existing link destinations. Newly added slides in such a project get IDs.
- Missing or duplicate target IDs are not guessed. The editor shows warnings
  (including a presentation-wide list of affected slides); the player disables
  those actions. Deleting a target does not retarget its incoming links.
- Layer links are independent of `effect` and its settings. Replacement of a
  linked image still uses the existing image-replacement logic.
- Labels are plain text, limited to 500 characters, rendered with `textContent`.
  Invalid URL drafts are warned about and omitted from saved actions. Runtime
  validation independently rejects malformed imported actions. Relative URLs,
  embedded whitespace/control characters, credentials and non-HTTP(S) schemes
  are not accepted.
- An old player ignores these fields; a text-link label will not appear there.
  **Saving in an older editor can strip IDs and links.** Keep a backup and edit
  linked projects with the updated editor. Previously exported HTML is unchanged;
  re-export it to include link support.

## Hit testing and playback limits

- Image links are supported for static plain images and the current **Transform
  with Blur = 0**. Other effects, including Zoom, Frame Animation and custom
  effects, retain their configuration but receive an editor warning and no active
  image link. Supporting animated effects requires a separate rendering/geometry
  contract; it was not added here. Animated image files were not validated.
- A bounded alpha mask is read once from the rendered image/canvas. When the
  project origin taints that canvas, a bounded clean bitmap from the same source
  is used for a one-time mask; Transform uses its actual existing draw code.
  Browser security is not relaxed. If reading/decoding fails, hit testing fails
  closed. Remote media with restrictive CORS may therefore be non-clickable.
- Masks use at most 256K pixels per layer / 1M per slide. There is no continuous
  mask animation or per-frame pixel readback. Extremely fine or nearly transparent
  pixels (alpha below 8/255) are not interactive. This is not a promise of support
  for arbitrary dynamic/custom effects.
- Pointer hit tests follow the displayed contain-fit bounds, including resizing
  and scrolling. Transparent regions fall through to lower layers. Opaque upper
  layers block lower image links, even when the upper layer has no link. An
  unsupported/unreadable upper effect conservatively disables underlying image
  links. Fully transparent or fully obscured links are not keyboard-focusable.
- Image focus buttons do not intercept pointer events. Pointer routing is confined
  to the current visual layer and leaves controls and separate text links alone.
  Links are inactive during slide loading/transitions.
- Internal activation calls the existing `jumpTo` / `playFrom` navigation path,
  starts the destination from the beginning and uses its normal transition. Before
  leaving, it cancels timers, resets outgoing/global audio, invalidates pending
  playback and calls effect/link cleanup. Repeated activation is guarded.
- External activation uses `window.open(..., '_blank', 'noopener,noreferrer')`.
  Electron validates the normalized HTTP(S) URL again in its trusted-window
  handler before `shell.openExternal`, denying the new application window. Both
  desktop and browser playback remain paused on focus return.

## Validation

`tests/interactive-links.test.cjs` covers consistent editor/player/main URL
validation; optional-ID assignment, reorder, duplicate, deletion and ambiguity;
save/load preservation of effects and actions; unchanged legacy serialization;
effect support restrictions and mask bounds; safe portable embedding of labels.

The isolated Chromium/Electron fixture exercises the actual editor and local and
portable players: UI setup, save/reopen, reordered targets, text/image internal
and external actions, repeated clicks, audio/effect/timer cleanup, focus return
and Resume, Transform, transparent/opaque overlaps, invisible and unsupported
delayed effects, missing targets, forbidden protocols, native Chromium Enter/Space
activation and visible focus rings, scrolling, and legacy playback without links.
External opening is intercepted; HTTP/HTTPS media requests are blocked. No real
site is opened, and no original project is used. The fixture emits a JSON report
and screenshots under ignored `tmp/interactive-links/`.

Final focused unit/regression run: **57 passed, 0 failed, 2 opt-in browser tests
skipped**. The interactive-links browser fixture was run separately and passed
**27 player scenarios** across desktop and portable playback, plus editor
save/reopen/reorder/duplicate/delete checks. The PHP security/ZIP subset passed
18 tests with one optional test skipped.

Run unit tests with `node --test tests/interactive-links.test.cjs`. To also run the
isolated application fixture, set `MOVEMENT_TEST_INTERACTIVE_LINKS=1` for that
command (Electron must be permitted to launch).

Existing player readiness/audio/module-policy, editor layout/save-state,
workspace, portable-HTML and local PHP ZIP/security tests were also run. PHP tests
needed execution outside the sandbox for their loopback server and temporary
configuration. The previously recorded registry-driven image test still fails
on the locally installed Appear entry, independently of these changes; its other
cases and audio/Frame Animation regression tests pass. No installed distribution,
Safari or Mac was tested. Web editor markup was updated, but a complete web-editor
browser session and real OS browser handoff remain separate checks.
Portable focus outlines were also verified in screenshots. In the desktop iframe,
Chromium verified `:focus-visible`, its outline style, and keyboard activation,
but the hidden-window capture did not paint the outline; confirm visible focus
with a real focused installed-app window before distribution.

## Components for a future update

- `studio/editor/interactive-links-editor.js` (new), `json-maker-logic.js`,
  `json-maker.html`, and shared `editor-layout.css` (explicit dark select/option
  colors prevent white text on white native menus); website installations also
  need root `json-maker.php`.
- `studio/player/player-runtime.js`; both portable exporters embed this runtime
  already, so no additional portable dependency or engine file is needed.
- `desktop/main.cjs` (resource allowlist and safe opener) and new
  `desktop/services/external-link-service.cjs`.
- Regression test / fixture and this document belong in source control.

All application changes are shared by Windows and Mac. Existing package globs
already include the new editor/service files. Packaging/signing, installed-app
resource inclusion, macOS default-browser handoff, keyboard/focus/Retina behavior,
and portable HTML in Safari require separate Windows/Mac package validation.
The older narrowly scoped website-update inventory is not a manifest for this
feature and must be prepared separately when update contents are selected.
