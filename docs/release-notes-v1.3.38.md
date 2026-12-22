# PCB Scene3D Viewer 1.3.38

Pads with an outline of their own appear in full.

- A `pcb_smtpad` with the shape `polygon` became a rectangle of 1 mil, so it was missing in the
  3D view and in exported boards. A plated hole with the shape `hole_with_polygon_pad` filled the
  whole box around its outline. Both now follow their outline on the top and on the bottom, in the
  3D view and in exported STEP, WRL, GLTF, and GLB files.
- Free areas inside a pad stay free, and separate islands become separate bodies. This also holds
  for outlines that reach them with a slit or a bridge without a width.
- Silkscreen is kept off the copper of the outline only, no longer off the whole box.
- Drills beside the middle of a pad (`hole_offset_x`, `hole_offset_y`) were cut in the middle of
  the pad in the 3D view. They now lie where they belong, as they already did in exported boards.
- Slots that state only `hole_width` and `hole_height` were as wide as the shorter side of their
  pad. They now keep their own width.

## Verification

- A made-up KiCad board with nine such pads on both sides, turned, with round holes and a slot
  beside the middle, compared with the pad areas of KiCad 10: the copper in the 3D view and in the
  export differs by less than 1 %, which comes from the corners that stand for round edges.

## Compatibility

- Pads of a scene may state `outlineRegions`, see [the model format](model-format.md). Scenes
  without them are drawn as before.
- `PcbScene3dPadFactory.resolvePadSurfaceSpec` returns the kind `polygon` with `regions` for such
  pads.
