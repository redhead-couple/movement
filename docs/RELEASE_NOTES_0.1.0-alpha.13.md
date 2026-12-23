# Movement Timeline Studio 0.1.0-alpha.13 for Windows x64

Alpha 13 adds six effects and two transitions. The editor now offers 33 effects. Scattered Orbs remains available for playback and editing in older projects, bringing the registry to 34 effects and 8 advanced transitions.

## New effects

- **Depth & Parallax** estimates depth offline and moves the camera through a still image.
- **Puppet & Pose** lets you pose and animate parts of a picture.
- **Magnify & Explore** moves a lens over details or reveals a second picture.
- **Reflections & Mirrors** creates mirror and water reflections.
- **Reveal & Hide** controls which parts of a picture appear or disappear.
- **Travel & Routes** animates a journey with stops and optional audio announcements.

## Transitions and updates

**Wipe & Compare** and **Slide & Push** preview the change between neighboring slides. Photo Story adds per-picture timing. Count & Calculate (formerly Adding Items Into Area) adds practice slides and recorded voice clips. Several effects can follow the rhythm of a local audio track.

Depth & Parallax includes Depth Anything V2 Small and ONNX Runtime Web. See the notices and licenses in `studio/maker/depth`.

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
