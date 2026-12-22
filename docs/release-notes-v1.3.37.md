# PCB Scene3D Viewer 1.3.37

Filled shapes on the silkscreen reach as far as their line.

- A filled `pcb_silkscreen_path`, or a filled note path or rectangle that stands for the
  silkscreen, showed only its area. Its line runs along the edge, so the shape was too small by
  half the width of that line on every side. Now the line is drawn as well, in the 3D view and
  in exported STEP, WRL, GLTF, and GLB files.
- This also holds for filled notes, where a view shows notes.
- Only a stated `stroke_width` above 0 counts. Shapes with `has_stroke: false` have no line, and
  neither have those with `is_filled: true` that do not state `has_stroke: true`, since
  CircuitJSON gives every shape a width. Rows of Altium boards state a width of 0.

## Verification

- A made-up KiCad board with filled shapes on both sides, compared with the Gerber files of
  KiCad 10: all four formats now cover them up to the edge of the line.

## Compatibility

- Two tests expected filled paths without their line and state it now.
