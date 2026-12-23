# Advanced Transition Contract

Saved slides keep advanced transitions in `transitionDraft`. The player uses this object only when `enabled` is true; otherwise the existing simple string `transition` is used.

```json
{
  "version": 1,
  "enabled": true,
  "name": "Soft Wipe Transition",
  "engine": "soft-wipe",
  "maker": "transitions/soft-wipe-maker.html",
  "config": {
    "duration": 1,
    "easing": "ease"
  }
}
```

Runtime engines live beside their makers as `transitions/{engine}-engine.js` and export:

```js
export function runTransition({ root, outgoing, incoming, config, duration, onComplete }) {}
```

Every engine must call `onComplete()` exactly once, clean up inline animation styles, and tolerate missing or partial config values. If an engine fails to load or throws, the player falls back to `fade`.

## Wipe & Compare

Select **Wipes → Wipe & Compare** on the incoming slide. The maker previews
the two slides as still pictures, falling back to sample scenes if a picture
is missing. Preview URLs stay in the editor. Automatic playback uses the outgoing picture layers
(images, canvases and video frames) over the live incoming slide. Separate DOM
text and controls are outside the picture snapshot. If the outgoing pane has
no drawable media, playback falls back to a fade.

The `wipe-compare` transition shares `effects/wipe-mask.js` with the `wipe`
effect. Both portable exporters inline the helper locally. Reverse changes
the wipe direction. The transition always completes on the incoming slide.

## Slide & Push

Select **Cinematic → Slide & Push** on the incoming slide. The maker previews
the current pair of still pictures, using sample scenes when either picture
is unavailable. The player captures both panes' visible images, canvases and
video frames. Text and controls outside these layers remain separate.
When either pane has no drawable media, the transition falls back to a fade.
The player restores the live panes on completion or cancellation.

The `slide-push` transition and versioned `slide` effect share
`effects/slide-motion.js`. Both offline exporters embed the renderer.
The transition can pause during travel and always finishes on the incoming slide.
Book Mode opens from the center. Panorama blends adjacent edges. The maker
keeps automatic setting previews quiet. Replay includes any selected sound.
The sound player and custom clip format are documented in
[Effect authoring](../docs/EFFECT_AUTHORING_CONTRACT.md#reusable-movement-sounds).
