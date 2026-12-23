# Movement 0.1.0-alpha.10 — local release candidate

Prepared 2026-11-02. Not published or deployed. This candidate includes the accumulated local improvements since alpha.8 and the private alpha.9 test package.

- Native Foreground text layers with the accepted compact image OR text workflow. Empty layers show Text; existing text shows Edit Text. Add Foreground Layer remains the only way to add a layer.
- Visual text composition, safe selected-text bold/italic/underline/font size, Hebrew/English direction, position, wrapping, timing, fades and optional links. Curated system fonts may render differently across Windows, Mac and portable browser playback.
- No global Add Text Link button. Existing legacy text links remain available in collapsed management and retain playback/export compatibility.
- Local HTTP online text entry works without crypto.randomUUID; online composition resolves protected effect images through authorized media URLs.
- Primary-image replacement stays synchronized with effects including Appear; secondary images and settings remain intact. Audio replacement, including same-name files, uses the replacement on the next play.
- Batch image/frame-sequence import, WebP handling, offstage Frame Animation coordinates and interactive links are retained.
- Appear: Laura de Lange, created with Claude Code (2026). The supplied MIT license notice is retained unchanged. The separate Affection update was unavailable and is NOT included.

## Local verification and update limits

Use a newly extracted Kit and separate user data for testing. Do not replace an existing installation or workspace in place. Back up projects, app preferences, custom engine/maker files, registry entries and component metadata together. Copy only a test workspace into the new Kit and reconcile custom entries with the new registry. Keep the complete old application and matching data snapshot for rollback; do not save new text projects in an older version.

The full website ZIP, desktop installer/Kit and a portable slideshow export are different deliverables. The website ZIP excludes site configuration, database and private projects. No live upload or external distribution is authorized.

An installed clean/upgrade test requires an isolated Windows user or VM. A portable test does not certify an installed upgrade. Mac runtime, Safari, installed Mac upgrades and code signing remain unverified. See the candidate verification report for actual final results.
