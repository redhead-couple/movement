# Movement Timeline Studio 0.1.0-alpha.12 for Windows x64

Alpha 12 adds **Adding Items Into Area** and updates Affection, Morph, Zoom, Transform, Frame Animation, Cursor Move and Click, and other effects. Morph includes offline face landmark detection. The editor adds undo and redo, slide duration controls, and audio clip lengths. New slideshows get a starter cover. Full playback from the library requires an opening image. You can still save drafts and play from the current slide.

## Choose one download

- **Authoring Kit ZIP** — Extract the entire ZIP into a new writable folder and open `Movement Timeline Studio.exe`. This portable edition includes editable source and keeps projects in the adjacent `workspace` folder.
- **Setup EXE** — Close Movement before running the installer. This edition creates Windows shortcuts and stores projects under `Documents\Movement Timeline Studio\private-data\slidedeck`.

Both downloads are unsigned alpha builds. Windows may display an unknown publisher warning. Each download has a matching SHA-256 checksum file.

## Keep your work when updating

Back up your current project library and custom components first. Keep the old application and its matching backup until you have reopened and played your projects.

For the portable Kit, close both copies and copy the complete old `workspace` folder, including hidden metadata, beside the new executable before creating any projects. Use a fresh destination. Keep any custom effects, transitions, registries and `.movement-components` metadata under the old `resources/app` separately. Reconcile custom components individually.

When switching between editions, use **Export portable ZIP** in the old edition and **Import slideshow** in a writable workspace in the new one. The two editions use separate project libraries.

## Scope and credits

The Appear effect was created by Laura de Lange with Claude Code (2026). Its license notice is preserved. MediaPipe notices and licensing are included in studio/maker/mediapipe. This prerelease covers Windows x64 only.
