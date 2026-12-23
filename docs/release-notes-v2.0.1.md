# PCB Scene3D Viewer 2.0.1

Pads of exported boards have the shape that the 3D view shows.

- Pads with round corners keep them in exported boards. Until now rounded rectangles and ovals
  were written as rectangles, and round pads as squares if their source states them as a square
  with the largest corner radius, as KiCad boards do for round pads without a drill or with one
  beside the middle. The radius counts for each face on its own.
- Copper that lies beside the `x` and `y` of its pad turns with the pad, and the drill stays where
  the board has it. Exports moved the drill along with the copper.
- A drill that reaches over the edge of a pad cuts it open. Where it parts the pad, every piece is
  a body of its own, named `pad-top-1-island-1` and so on.
- The 3D view and the export take the shape from one place, `PcbScene3dPadSurfaceShape`.

Round corners are drawn in 3 to 8 straight pieces, depending on their radius, at most 0.005 mm off
the curve up to a radius of about 1 mm.

## Compatibility

- Scenes keep their fields, and the 3D view looks as before.
- Exported files of boards with many round pads get larger. In the worst case, a board of nothing
  but 16,800 such pads, a GLB file has 127 instead of 51 MB, WRL 44 instead of 20 MB, and STEP 40
  instead of 19 MB, and writing one takes about 1 to 1.5 seconds longer. Compressed, they have 3
  to 10 MB.

## Verification

- 103 pads of three made-up KiCad boards, exported as GLB, GLTF, WRL, and STEP: rounded rectangles,
  ovals, circles, rectangles, and outlines of their own, turned, on both faces, with round and
  slotted drills in the middle and beside it. All agree with the copper of KiCad 10 on a grid of
  0.01 mm except for cells on the edge. With 2.0.0, 42 of the 54 pads per face of the first board
  differed.
