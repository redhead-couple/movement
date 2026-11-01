# Reviewed image imports (local, unreleased)

Implemented and checked on Windows, 2026-11-01. Source metadata remains
`0.1.0-alpha.8`, based on HEAD `a3c58542e0f3dd2a4a818fdc11076e91886f5c5a`
plus the existing local changes. No application package or new version was built.
The private alpha.9 rollback candidate is unchanged in
`dist/rollback/0.1.0-alpha.9-2026-11-01/`; all eight manifest hashes were verified.
Its Windows ZIP SHA-256 is
`03f86d7316d13cbe10da633f3be54defd24fb7b903573c50ad2bf7c275010f76`.

## Release note

Media now imports multiple images without replacing existing files or changing
layer assignments. Frame Animation accepts multiple selected images, sorts them
in natural numeric order, and requires review before applying the sequence.
Matching numbered images already in the project can be included explicitly from
a single selected seed. Missing numbers, duplicate numbers, mixed naming groups
and invalid images are reported before acceptance.

## Use

1. In the desktop editor, open **Media > Import Images**, select files, review
   their thumbnails and names, and choose **Import checked images**. A collision
   is unchecked by default; select it to keep both using the displayed new name.
2. In **Frame Animation**, select multiple frame images. Review **Final frame
   order**, deselect unwanted images, and acknowledge any warnings. For an
   existing sequence, choose **Append to existing frames** or **Replace frame
   list**, then **Use this frame order**.
3. Selecting one numbered image can suggest matching images from the current
   project library. They are unchecked until explicitly included. Prefix and
   extension must match exactly; no files from a different folder or external
   series are silently discovered or imported.
4. Apply the effect and save the project. Imported media is stored immediately;
   applying/saving records the selected sequence in the effect.

The existing frame list is preserved when review is cancelled or decoding fails.
If files were successfully imported but loading the accepted sequence fails, the
old frame list remains and the new files remain available in the project library.

## Implementation and compatibility

- `studio/maker/image-import.js`: shared numeric ordering, naming checks, decoded
  previews, keyboard-accessible confirmation dialog, browser upload preparation.
- `desktop/main.cjs`, `desktop/preload.cjs`,
  `desktop/services/workspace-service.cjs`: multi-file native picker and an
  owner-bound, expiring prepare/commit/cancel transaction. Source bytes are frozen
  for review. Complete files are staged and linked without overwriting; failures
  remove only unchanged batch-owned files.
- `studio/editor/json-maker.html`, `studio/editor/json-maker-logic.js`,
  `studio/maker/maker-engine.js`: Media/library import routing. Single-image
  replacement and audio replacement retain their existing routes.
- `effects/frame-animation-maker.html`: explicit sequence review, project-only
  suggestions, all-frame decoding before applying the accepted list.
- `json-maker.php`: authenticated, CSRF-protected image-only batch upload with
  MIME/decode checks, quota checks, project locking and no-overwrite commit.
- `distribution/desktop-authoring-kit.manifest.json`: requires the new shared
  helper. Existing desktop package allowlists already include its directory.

No project-format migration: frames remain ordered relative `img/...` strings in
`config.frames`. No engine, animation timing, repeats, coordinates or end behavior
changed in this work. Existing lists are not sorted or rewritten on load. Portable
players need no new import helper; they receive the existing engine and referenced
images. Older players use the same frame data format.

The native picker reads only explicitly selected files. Browser code uses only
the selected FileList and authenticated project-library entries; it does not scan
neighboring files on the user's computer. Desktop Media is the existing desktop
interface; this change does not add that panel to the web edition.

Batch limits: 100 images / 256 MB; existing per-file limits and web-server upload
limits also apply. Web uploads support PNG, JPEG, GIF and WebP and require PHP GD
for decoding (no dependency or server configuration was installed/changed).
Native formats must pass the existing signature rules and Electron's decoder.
Safe commit requires filesystem hard links; Windows NTFS was tested. Unsupported
filesystems fail safely instead of falling back to replacement.

## Verification

New focused suites:

```powershell
node --test tests/image-batch-import.test.cjs tests/image-batch-web.test.cjs
```

All 10 tests passed. They cover ordering, gaps/ambiguous names, collisions,
cancellation, owner validation, immutable review data, replay rejection,
destination races, partial-commit recovery, actual authenticated multipart PHP
requests, CSRF rejection and invalid images. The PHP test runs a disposable
loopback server with GD enabled only for that process.

Electron integration uses `tests/fixtures/image-batch-browser.cjs` with a new
empty fixture directory under `tmp/`, then a second process with `--restart`:

```powershell
$env:ELECTRON_RUN_AS_NODE = $null
& .\node_modules\electron\dist\electron.exe .\tests\fixtures\image-batch-browser.cjs --fixture=tmp/image-batch-manual-check
& .\node_modules\electron\dist\electron.exe .\tests\fixtures\image-batch-browser.cjs --fixture=tmp/image-batch-manual-check --restart
```

Do not reuse an existing project directory as the fixture. The harness isolates
workspace/profile paths and blocks HTTP/HTTPS. Native file-picker responses are
automated; the actual editor, IPC, decoder, review UI, save and export code run.
The first process must finish successfully before running `--restart`.

Successful recorded run: `tmp/image-batch-implementation/browser8/`:

- Media multiselect; explicit keep-both; invalid-file exclusion; unchanged old
  image and flow; cancellation imports nothing.
- Browser FileList change reaches the shared dialog, flags duplicate/mixed names,
  focuses the dialog, and cancels without changing the sequence. Successful web
  upload is covered separately against the real PHP endpoint, not a complete
  manual browser session.
- Native multiselect and single project-library seed both produce 1, 2, 10 after
  approval. Maker preview pixels, local player canvas draws and exported offline
  player canvas draws confirm the sequence. Review screenshots were inspected.
- Full Electron process exit/restart preserves frame paths/order and every effect
  parameter. An actual portable slideshow ZIP was exported, extracted and played
  offline; only the extracted test player was instrumented to observe draws.
- No renderer errors or attempted network requests in these Electron runs.

Relevant regression run: 188 tests, **183 passed, 2 failed, 3 skipped**.
Suites: image-batch-import, image-batch-web, maker-media-routing,
frame-animation-coordinates, workspace-service, desktop-portable-player,
portable-project-import, editor-image-replacement, editor-audio-replacement,
interactive-links, effect-maker-security, distribution-config,
desktop-authoring-kit and media-replacement.

The two existing failures are the Appear primary-image replacement expectation
and the distribution test's old exact router-text assertion (also absent at
HEAD). Neither was changed. Three opt-in browser suites (general portable titles,
interactive links, media replacement) were skipped; they are not claimed as
browser retests. The separate image-batch Electron integration above did run.
The frame-name security test was adapted to the renamed following import function;
its text-safety and remove-button assertions are unchanged. Syntax checks and
`git diff --check` passed.

Before the import-only local commit, the image-batch-import, image-batch-web,
effect-maker-security, maker-media-routing and desktop-authoring-kit suites were
rerun: **80 passed, no failures or skips**. The commit excludes the earlier
Frame Animation coordinate/duration changes, other unfinished work and generated
test projects. Those earlier changes remain in the working tree.

Preservation checks confirmed unchanged hashes for Frame Animation's engine,
Transform maker, effects registry and Appear files, and unchanged package version
files. Earlier frame-maker coordinate/duration/drag changes were retained.
Participant projects, the active installation and the rollback package were not
used as test workspaces. Appear credit and Affection remain separate work.

## Still to verify before distribution

No new installed package was built or tested. Native dialogs were automated, so
a manual OS picker pass remains. Mac native decoding, picker behavior, filesystem
commit and packaged execution require separate Mac testing; no Mac environment
was available. Non-NTFS storage was not tested. A complete browser UI-to-PHP
save/reopen session remains separate from the tested FileList UI and PHP endpoint.
Future packaging must include the changed desktop/editor/maker files and shared
helper together. A web deployment additionally needs the updated PHP endpoint.
