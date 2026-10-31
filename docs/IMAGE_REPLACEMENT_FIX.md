# Layer image replacement — local fix, not released

Prepared on 2026-10-31 against local source version `0.1.0-alpha.8`, base commit
`ec24454af0d40f214da6371596c9bdde1f55fc8d`. No version bump, distribution build,
deployment, or delivery is part of this change. Installed tester versions are
not assumed to match this checkout.

## Release-note draft

Replacing a layer image now also updates a supported effect's linked primary
image, preserving its other settings and secondary images. Previously the layer
could save image B while the effect continued to play image A, including after
reopening the project. Verified with Zoom / Pan on background and foreground
layers, using library selection and desktop file import.

This is limited to image replacement. It does not address audio replacement,
unreproduced effect loss, or the unavailable Appear effect.

## Scope and image contracts

The only changed application component is `studio/editor/json-maker-logic.js`.
Image selection/import updates the background setter or foreground-layer setter;
these copy the effect wrapper/config and replace only its linked `config.imgSrc`.
Existing file-input upload handlers use the same setters after successful upload.
Cancelled/failed imports leave the layer and effect unchanged. Player, effect
engines, makers, registry and storage services are unchanged.

The allowlist was checked against the current makers' exports and engines'
image inputs, not inferred from arbitrary path strings:

| Effect group | Primary input | Inputs deliberately preserved |
| --- | --- | --- |
| transform, zoom, blur, darken, sequencer, flash, color-spread, rain, affection, ghost, highlight, pulses, focus-formation, scattered-idea, diverge, route, cursor-move-and-click, ripple, wave, soft-glow | `config.imgSrc` | All other fields |
| morph, slide, wipe | `config.imgSrc` (start/base/leaving image) | `config.imgSrc2`, even when equal to the old primary path |
| frame-animation | `config.imgSrc` (base image) | The entire `config.frames` sequence |
| slideshow | No proven link to the layer's image | Entire `config.images` list; no automatic change |
| scattered-orbs | No image input | Entire effect |
| Unknown/custom engines, legacy name-only effects, missing primary references | Not established | Entire effect; requires individual inspection |

Synchronization requires that the previous layer source and the effect's primary
source identify the same image. Existing bare names and `img/` references compare
equally; output retains the effect's bare/prefixed convention. Direct URLs match
only exactly and are not reduced to basenames. Different folders and filename
case are not treated as the same image. No recursive replacement of paths,
secondary references or sequences takes place. Foreground cursor-move-and-click
intentionally does not render its base image; that engine behavior is unchanged.

## Existing projects and compatibility

There is no schema change, migration, load-time rewrite, or batch repair. Existing
projects remain readable with the same version-2 flow format. The fix applies to
subsequent image replacements where the previous primary link is consistent.
An existing consistent project benefits on its next replacement.

A project already saved with layer B / effect A is left as-is, including if B is
reselected. Review it in a separate copy: establish the intended primary image,
change only the effect's primary reference through its existing effect editor/JSON
editor, preserve other parameters/secondary media, then save and verify playback
after reopening. Do not delete/recreate the layer or run an automatic migration.

Known limits: ambiguous/custom contracts and sequences remain unsynchronized;
adding support requires auditing their semantics. Intentionally independent
primary sources are preserved when they differ from the previous layer source.
As with any image replacement, changing the primary image may alter the visual
result of an effect while leaving its numeric settings intact.

## Verification

Automated regression coverage is in `tests/editor-image-replacement.test.cjs`:
15 cases exercise library/native import, background and multiple foreground
targets, browser upload success/cancellation/failure, all 24 audited image
contracts, secondary paths equal to the old primary path, File/Unicode/direct
URL references, shared effect objects, unknown/mismatched definitions and layers
without effects. Browser upload HTTP responses are mocked in these tests.

Relevant suites: editor-image-replacement, editor-save-state, editor-layout,
maker-media-routing, zoom-effect, player-readiness and registry-integrity.
All 55 tests passed. The filesystem-backed save test required rerunning outside
the Windows sandbox after an EPERM on its disposable fixture's atomic rename.
Syntax and whitespace checks passed. The entire repository suite was not run.

Local Electron verification uses the installed Electron 43.2.0 runtime and the
checkout's actual host/preload/editor/player. A test harness redirects storage,
supplies native file selections, briefly shows preview windows for reliable
visual capture and blocks HTTP/HTTPS; it exercises
the packaged storage route but is not a built/installed distribution test.
Only disposable projects and a copied Laura/sponges project are edited. Evidence
and the repeatable local harness are under `tmp/image-effect-investigation/`;
they contain private test material and must not be included in an update.

All nine Electron scenarios passed: Zoom background/foreground × library/native
import; no-effect background library replacement and foreground native import;
Morph background replacement; Frame Animation foreground import; and replacing
the first slide's Zoom foreground image in a copy of Laura/sponges. The final
evidence is `tmp/image-effect-investigation/fixed-1793415902829/report.json` with
PNG captures alongside it. B was drawn in unsaved preview, saved preview and
reopened preview, and appeared in the editor's static image model. Serialized
effect definitions were compared in full: only `imgSrc` changed; Zoom retained
`zoomEnd=2.3`, Morph retained `imgSrc2`, and Frame Animation retained `frames`.
The reopened Zoom screenshot was also visually inspected and showed blue B.
Original Laura files matched their pre-test SHA-256 hashes; no HTTP/HTTPS request
was made. Laura's other slides reference unavailable Appear and produced existing
unregistered-engine messages during preload; those slides were not validated.

Full application restart follow-up also passed for all four Zoom routes:
background/foreground × library/native import. Four new test projects were
created, A was assigned Zoom with `zoomEnd=2.3`, then replaced by B and saved.
The first Electron application quit normally (PID 16084); the harness waited
until its main and recorded helper processes had all stopped before launching
another Electron application (PID 29096) with the same isolated storage/profile.
The new application loaded the saved projects without resaving them: the entire
effect definition matched the expected configuration, the editor referenced B,
and playback drew B without A. Flow and B-image hashes were unchanged after
reopening. Both applications quit normally; no renderer errors or HTTP/HTTPS
requests occurred. Application source and version files were unchanged.

Evidence: `tmp/image-effect-investigation/cold-restart-1793418062148/result.json`
and `restart-report.json`, with screenshots alongside them. The local two-process
harness is `tmp/image-effect-investigation/cold-restart.cjs`. No original project
was opened or copied in this follow-up. This completes full-restart verification
in the local Windows source runtime; installed distribution and Mac checks below
remain separate requirements.

Run the relevant automated suites with:

```powershell
node --test tests/editor-image-replacement.test.cjs tests/editor-save-state.test.cjs tests/editor-layout.test.cjs tests/maker-media-routing.test.cjs tests/zoom-effect.test.cjs tests/player-readiness.test.cjs tests/registry-integrity.test.cjs
```

## Future update contents and platform checks

The runtime payload for this fix is the shared editor script
`studio/editor/json-maker-logic.js`. Tests and this document are development/release
evidence, not required runtime components. No new dependency or effect package is
needed. The file is shared by the PHP web editor and the desktop source on Windows
and macOS; it is included by the Windows packaging allowlists and by the existing
Mac development-kit source allowlist. Those Mac-kit files were not modified.

Before packaging, record Laura's, Tom's and Joanna's exact application version,
distribution type, OS and CPU architecture. Joanna uses Mac, but her installed
version/layout is unknown. No macOS environment is available here: Mac launch,
native file dialogs, filesystem paths and permissions, and save/reopen/playback
must be verified separately on the actual target Mac distribution. Do not send
a Windows executable as a Mac update. Preserve workspaces and custom components.

For Windows, separately verify the source-visible Authoring Kit and/or installer
layout actually in use (including ASAR contents where applicable). For each target
package verify that the updated script is present and loaded, then repeat A →
Zoom → B in background/foreground via library and native picker, save, quit the
whole application, reopen, and play. Confirm `zoomEnd=2.3`, no-effect behavior,
secondary-image preservation, and an unchanged user workspace. Also check the
standalone project player and regenerated portable output from the installed
build. The live/PHP web UI has not been exercised for this fix. No package has
been prepared or published, and no files have been sent to testers.
