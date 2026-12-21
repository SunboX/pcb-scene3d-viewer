# PCB Scene3D Viewer 1.3.16

Switching between the top and the bottom view keeps the same place of the board in the middle, at the same zoom. The view used to jump to the opposite place, because the scene is mirrored for the bottom view and the camera stayed where it was.

- The switch from the isometric to the bottom view follows the same rule, so a centered component stays in the middle.
- The `isometric` preset still shows the whole board.
- Scenes in the `kicad-3d-y-up` coordinate system are not mirrored and behave as before.
