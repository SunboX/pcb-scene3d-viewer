# PCB Scene3D Viewer 1.3.31

Texts on the bottom of CircuitJSON boards read the right way round.

- A text on the bottom whose row does not state `is_mirrored` is mirrored as seen from the top, so it can be read from below. It was drawn backwards. This holds for silkscreen, copper, notes, and fabrication notes.
- Mirrored texts of boards that count `y` up turn counter-clockwise, as `ccw_rotation` says. They turned the other way.
- A row that states `is_mirrored` or `is_mirrored_from_top_view` is taken at its word, also when it says `false` on the bottom.

The toolkits for KiCad and Altium Designer always state the field. Boards of KiCad, Altium Designer, and Gerber files look the same as before.

## Verification

- Silkscreen, copper, and note texts with three alignments, five angles, and all statements on both sides, 270 cases, against the rule of tscircuit: no difference. Version 1.3.30 had 99 of them wrong.
- The rule comes from the code of tscircuit, read on 2026-12-22: `SilkscreenText` in `@tscircuit/core` writes no `is_mirrored`, and `circuit-to-canvas`, which draws the 2D and 3D views, mirrors `is_mirrored ?? layer === "bottom"` before it turns the text. `circuit-json-to-kicad` reads a missing field the same way.
