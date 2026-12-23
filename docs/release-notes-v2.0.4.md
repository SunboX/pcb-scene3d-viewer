# PCB Scene3D Viewer 2.0.4

Slanted texts of KiCad boards turn as in KiCad, whether they are mirrored or not.

- The 3D view and exported boards turned texts the wrong way that are mirrored on the top, or not
  mirrored on the bottom. This holds for texts on copper and on the silkscreen, of boards opened
  directly and of those saved as CircuitJSON.

## Compatibility

- Rows of KiCad boards count the angles of texts on the bottom with the clock and all others against
  it. `mirrored` no longer changes this.
- Scenes keep their fields. For the texts named above, `rotation` has the opposite sign. All other
  texts are the same as before.
