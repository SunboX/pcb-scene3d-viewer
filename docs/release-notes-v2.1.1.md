# PCB Scene3D Viewer 2.1.1

A board appears sooner, its copper follows earlier, and boards with many texts need far fewer
textures and draw calls.

- The first picture shows the board without its drills and openings, and the controls work at once.
  The worker computes the exact board and the copper while the view is being set up. Until now it
  got its first task after that.
- Drills are cut out of the copper with much less memory. The copper of two large boards takes 451
  instead of 717 and 761 instead of 1,051 milliseconds.
- The texts in outline fonts of a board share a few textures and meshes. Until now each of them had
  its own. See [Texts in outline fonts](rendering.md#texts-in-outline-fonts).
- Simple bodies that belong to a component model, and notches in the outline of a board, are found
  without comparing everything with everything.
- `overall`, the finished share of the loading time, counts every part of the view by the time that
  the view waits for it. The parts are computed at the same time now, so these times are shorter.

## Compatibility

- Scenes, options, and the exported factories keep their fields and parameters.
- The meshes of the board below the scene of the runtime are replaced once, when the exact board is
  there. A text in an outline font has a mesh of its own only when it is inverted or larger than a
  texture of 2048 by 2048 pixels.
- Letters of outline fonts can differ from those of 2.1.0 by a shade at their edges.
