# Editor audio replacement — local fix, not released

Prepared on 2026-10-31 against local source `0.1.0-alpha.8`, based on commit
`103d45d` (the separate image-replacement fix). No version change, distribution
build, deployment or delivery is part of this change.

## Release-note draft

Replacing an audio file while its inline editor preview is playing now stops
that preview. The next Play click starts the newly selected file. This applies
to narration and additional slide audio layers, including confirmed imports
that replace file contents under the same filename.

Previously, the field and saved project could already refer to B while the
existing preview Audio element continued playing A. The next click only stopped
A; another click was needed to start B. Additional-layer selection could also
rebuild the button with a Play label while A was still playing.

This fixes the reproduced inline-preview issue. It is not a claim to resolve
all of Laura's reported audio problems: persistent wrong audio after reopening
the project/player was not reproduced during diagnosis.

## Implementation and scope

The only application file changed is `studio/editor/json-maker-logic.js`:

- Track the owning slide, audio-layer index, source and button of the inline
  preview, independently of the currently selected slide.
- When that field's source changes, stop and release its Audio element, reset
  its playback control and revoke any preview-owned object URL.
- A successful desktop import with disposition `replaced` also invalidates
  playback of that exact project file. This covers unchanged filename strings
  and replacement through library import before selecting the library entry.
- Ignore callbacks from the old Audio element after replacement, so an aborted
  play promise or late ended event cannot reset the new playback control.
- Use the same preview lifecycle for the legacy preview entry point.

Changing volume or an unrelated field/slide does not stop the active preview.
Selecting the same source, cancelling/failing an import, or choosing Use
Existing for the current file preserves playback. Choosing a different existing
file is still a source change. If an import overwrites the backing file used by
the active preview, that preview is invalidated even if the import was initiated
from another field. Folder names and direct URLs are not collapsed to basenames.

The image fix, player runtime, timing rules, global-audio controls, storage
service, effects and registries are unchanged. No trimming, editing or new audio
capabilities are included.

## Existing projects and compatibility

There is no data-format change, migration, load-time rewrite or batch repair.
The correction applies to replacement actions in the updated editor. The
diagnosed preview mismatch was transient; the project already saved B, and a
fresh playback/reopen loaded B correctly. Such projects need no repair.

If a project actually saves an incorrect reference, it requires separate
inspection; this change does not guess a replacement or rewrite old projects.
Existing path conventions, volumes, other layers and slide-duration settings
are preserved. A new source is not auto-played: the user starts it with Play.

## Regression coverage

`tests/editor-audio-replacement.test.cjs` adds 16 focused behavioral tests using
the real editor functions and a controlled Audio implementation:

- Primary and additional layers: library selection, desktop import, typed
  filename, browser File upload, same-name replacement and library overwrite.
- A is released; one subsequent click plays B; volume and other data survive.
- Other fields/slides, unchanged sources and volume-only edits retain playback.
- Cancelled/failed imports and Use Existing retain the current preview.
- Exact project-file matching preserves unrelated folders and external URLs.
- Object URL cleanup, ended previews and late callbacks from the old element.

Relevant automated checks: 72 passed, zero failed, one skipped across the new
audio tests and existing image-replacement, editor-layout, save-state,
player-audio-preload and workspace-service tests. The skipped test is the
optional slow-network browser audio suite; local Electron playback is checked
separately. No distribution builder is invoked by this validation.

Local Electron verification passed all 11 scenarios on Windows with Electron
43.2.0: five routes for each of primary narration and an additional audio layer,
plus library replacement on a copy of Laura's project. The routes were existing
library selection, native import, same-name native overwrite, import through the
library followed by selection, and typed existing filenames. Each stopped A,
reset the control and played B on the first click. Saved data and B playback were
also verified after a full application exit and restart; all test-process IDs
were confirmed stopped between phases. Other project fields remained identical,
and primary-ended timing still controlled slide progression.

Evidence is in the ignored local fixture
`tmp/audio-replacement-investigation/fixed-1793419620558/report.json`, driven by
`verify-fixed.cjs` in that investigation directory. Test WAVs distinguish A
(2 seconds, low tone) from B (4 seconds, alternating high tones). All projects,
application profile and storage are isolated; HTTP/HTTPS are blocked. The Laura
project is copied, with original-file hashes checked before and after. Its
unavailable Appear effects remain outside the scope of this audio check.

## Packaging and remaining checks

The changed editor JavaScript is shared by Windows and Mac and is already
included by the desktop distribution allowlist. A future update needs that
editor resource in each platform's own package; no dependency, player or effect
engine update is required by this fix. Tests and documentation accompany the
source; local fixtures and private projects must not be packaged.

No Mac environment was available. Installed Windows and Mac bundles still need
verification with their actual versions: native file selection, filename
collision choices, preview stop/next-click playback, persistence after full
exit, and the packaged resource/cache behavior. Do not assume Laura's or
Joanna's installed version matches this checkout. Browser/PHP upload is covered
at handler level only, not by an end-to-end web-platform session. Native audio
source, duration and playback events are observed; physical speaker output is
not an acoustic listening test.
