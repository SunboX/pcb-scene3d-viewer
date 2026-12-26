# PCB Scene3D Viewer 2.2.1

Exported boards keep the round ends of arcs.

- Arcs of copper and silkscreen end round in STEP, WRL, GLTF, and GLB files, as they do in the 3D
  view. Until now, half a line width was missing at both ends.
- Where the round ends of an arc meet each other, the exported area stays in one piece and keeps
  its opening in the middle.

## Compatibility

- Entrypoints and options are unchanged.
- Full circles, tracks, and the interactive view look as before.
