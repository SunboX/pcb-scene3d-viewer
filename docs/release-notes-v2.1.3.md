# PCB Scene3D Viewer 2.1.3

Holes that overlap each other are open, in 3D and in exported boards.

- A shape is split into triangles only if its holes keep apart. A curve that is milled as a row of
  short slots, a row of drills, or a slot with a round hole at its end was therefore partly covered
  again, and parts of the board were drawn twice. Overlapping holes are now joined into their exact
  area first. This holds for the board, its solder mask, pads, filled artwork, and exports.
- A way that cuts a board leaves several pieces. All of them are drawn, with a line along the edge
  of each one, and an export contains a solid for each one: `board-1`, `board-2`, and so on. What
  lies inside of a closed way stays as well. Only crumbs narrower than 0.1 mm are left out.
- Slots and `board.cutouts` that reach over the edge of the board are cut there. Until now, the 3D
  view left them out.
- Round drills on the edge leave clean notches in exported boards. Until now, they left broken
  triangles.
- Exported boards have holes for pads, vias, and `board.cutouts` only. Until now, a board without any
  of them had holes wherever its silkscreen keeps a distance, so a Gerber board without a drill file
  was cut open under all of its pads.
- Both long sides of a slot are straight. One of them leaned by 3 % of the radius of the tool.
- A round drill that shares its opening with other holes or with the board edge gets neither a wall
  nor a copper sleeve of its own in the middle of that opening. The walls of the board are plated
  there.

## Compatibility

- Boards whose holes keep apart look as before, apart from the straight sides of slots.
- `PcbScene3dBoardShapeFactory.buildShape()` and `buildOutlineShape()` return the largest piece of
  a board that is cut apart. The new `buildOutlineShapes()` returns all pieces.
- `PcbAssemblyBoardSubstrateBuilder.build()` returns the largest piece, the new `buildPieces()` a
  mesh for each one. Boards of one piece are still called `board`.
- `PcbScene3dRuntimeBoardMeshes.buildBoardOutline()` returns a group of lines for a board of
  several pieces, as it does for a panel of several contours.
- `PcbScene3dBoardShapeFactory.openDrillKeys()` is new. It tells the round drills without a wall
  of their own.
