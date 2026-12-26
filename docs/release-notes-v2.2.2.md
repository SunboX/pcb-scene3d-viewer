# PCB Scene3D Viewer 2.2.2

Boards with many copper areas below the solder mask open faster, tracks and arcs can name the holes
in them, and slots in copper can have a wall of copper.

- Copper areas of Gerber boards may overlap, and each is drawn without what earlier ones cover
  already. An area is now only compared with the earlier ones whose sides it can meet. Until now, it
  was compared with all of them, so twice as many areas took four times as long. An area that lies
  inside of an earlier one, such as a covered via in a ground plane, needs no comparison at all.
- 2,000 areas in rows, each of which overlaps the next, take 0.03 s instead of 2 s. A made-up ground
  plane with 6,000 corners and 500 covered vias per side takes 0.6 s instead of 7 s.
- Tracks and arcs can state `holes`, like polygons. The view and exported boards open bare strokes
  there, with a wall in each hole. A pad that a Gerber file draws with a round pen thus keeps all
  its copper around the drill. Until now, such a stroke could only cover a hole or end before it.
- A pad without copper sizes can state `barrelOnly: true`. Its slot lies in other copper, such as
  an area, and has a wall of copper in the view. Until now, only the sizes of a pad could tell this.

## Compatibility

- Entrypoints and options are unchanged. Every area has the same triangles as before. Strokes
  without `holes` and pads without `barrelOnly` look the same.
