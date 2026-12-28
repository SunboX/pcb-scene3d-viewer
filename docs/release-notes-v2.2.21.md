# PCB Scene3D Viewer 2.2.21

- The preview and assembly writers now use the same embedded model orientation,
  origin corrections and mounting height. An export can start before a preview.
- Independently editable tracks and pours keep their own materials, even if
  both start with the same color. Assemblies use the preview palette for
  tracks, copper text and pours on each side. GLB can color board edges separately.
- Inverted text keeps signed font metrics, including punctuation above the baseline.
- Part selection and assembly meshes retain ownership when references repeat.
  Unpopulated parts remain empty and fabrication envelopes improve fallback bodies.
- Hosts can fit visible geometry to the viewport, toggle solder and static bodies
  independently, export a bare board and identify their own STEP producer.
