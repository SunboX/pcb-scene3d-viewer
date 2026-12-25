# PCB Scene3D Viewer 2.1.6

The 3D view cuts pads out of silkscreen areas exactly along their edges, and does so much faster.

- A hole of a silkscreen area stays open when a round pad crosses the edge of the area and the hole.
  Until now, the whole hole was filled.
- A round pad that crosses two sides of an area leaves the corner between them where it is. Until
  now, the area could reach up to 0.2 mm beyond its edge.
- Pads that cross the edge of an area leave a clean cut. Until now, a narrow
  strip of about 0.01 mm was missing beside them.
- Such areas fall into far fewer triangles. The silkscreen of a made-up board with 90 pads
  and 90 pieces of artwork per side takes 5,200 instead of 320,000 triangles, and 0.07 s instead of
  2.3 s.

## Compatibility

- Entrypoints and options are unchanged. Exported boards were not affected.
- Areas whose pads and holes lie apart from each other and from the edge look as before.
