# PCB Scene3D Viewer 2.1.4

Holes in the areas of the silkscreen stay open, in exported boards and over copper. Areas with
thousands of holes are built many times faster.

- Exported boards keep the holes of silkscreen areas, as the 3D view does. Until now, they were
  filled, so a text that is cut out of an area was a plain rectangle.
- Copper below the solder mask can be seen through the holes of silkscreen areas. Until now, it was
  missing below the whole area, unless the area was longer than half an inch.
- Areas of the silkscreen get a narrow edge in the 3D view, which closes gaps between neighbors. A
  toolkit can now say with `isStroke: true` that an area is a piece of a line or an arc. Such a
  piece gets no edge, so it is as wide as the whole line beside it.
- Silkscreen rectangles that state two corners (`x1`, `y1`, `x2`, `y2`) are exported as well.
- Copper areas with many holes no longer connect each hole with the outline by a search along all
  others. The covered copper of a board with two areas and 5,000 holes in each takes 2.8 s instead
  of 29 s, and its export 6 s instead of 23 s. The triangles are the same as before.

## Compatibility

- Entrypoints and options are unchanged. Areas without holes look as before.
- `isStroke` is optional. Older versions of the viewer ignore it and draw the piece 1.5 mil wider.
