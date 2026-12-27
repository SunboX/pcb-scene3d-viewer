# PCB Scene3D Viewer 2.2.6

Exported boards leave every hole open.

- GLB, WRL, and STEP files showed a hole as filled wherever other copper lay over it, such as
  a ground plane, a track that ends at the hole, or a pad that does not know of it. In boards
  from Gerber files, these were the pads of the bottom. All copper, silkscreen, solder paste,
  and texts now end at the edge of each hole and cutout, for boards of every source format.
- The plating of a hole is a wall, also where its copper is no wider than the drill. Until
  now, it was a solid cylinder there that filled the hole. The drill keeps its exact width.
- A blind via opens only the face of the board that it reaches.
- A board without an outline is drilled as well, and one with several contours is open at the
  cutouts of all of them.
- A board with rectangular holes in a row is a closed body. CAD programs did not read it as
  a solid before.
- A flat face with holes is one face with inner edges in STEP files, not hundreds of
  triangles. Small boards therefore stay solids, which CAD programs can measure: made-up
  boards with up to 24 vias between two ground planes, instead of 16, or with up to 24
  plated holes and their tracks, instead of 12.
- Bodies that cover no hole are exported as before.

Checked with a made-up board whose ground planes KiCad has filled, with vias, slots, and
thermal reliefs: at 60,000 points on each face, GLB, WRL, and STEP files have copper where
the GLB file of KiCad has it, with a tolerance of 0.03 mm at the edges.
