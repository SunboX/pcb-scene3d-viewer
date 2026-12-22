# PCB Scene3D Viewer 1.3.22

The 3D view shows CircuitJSON boards of other programs the right way round.

- CircuitJSON counts `y` up. The view mirrored every CircuitJSON board as if `y` pointed down, which is right only for the rows of the KiCad and Altium Designer toolkits. Boards of tscircuit and other programs came out as their mirror image, while their STEP, WRL, and GLB files were right. The view now takes the direction from the same place as the export.
- The bottom view of such boards is turned like the one of all other boards.
- Texts in copper and silkscreen of such boards are placed and turned in their own axes and stay readable.
- `model_board_normal_direction`, `model_origin_position`, `model_origin_alignment`, `size`, and `model_object_fit` of `cad_component` rows apply in the view as in the export. The view ignored them.
- Models of such boards keep the height that their row states. The view moved them onto the board.
- Generated bodies turn in the sense of their rows. On CircuitJSON of the KiCad toolkit they leaned the wrong way at odd angles.
- A size or an origin that belongs to a model file with several meshes is measured over all of them. The export did it for every mesh on its own and pulled such models apart.

## Compatibility

- Boards of KiCad, Altium Designer, and Gerber files look as before, except for the generated bodies named above.
- A host that builds scenes in `circuitjson-mm` itself and counts `y` down has to state `yAxis: 'down'`. The CircuitJSON adapter does it for the rows of the KiCad and Altium Designer toolkits.
- Placements can state `seatOnBoard: true` for models without a height of their own, such as those of companion files.

## Known limits

- `cad_component.rotation.x` and `rotation.y` are not used, neither in the view nor in the export.
- Models beside CircuitJSON rows of the KiCad and Altium Designer toolkits are still seated on the board. With `model_board_normal_direction` and no stated origin, their height in the view can differ from the export. Both toolkits do not write this field.
- Texts on the bottom that do not state `is_mirrored` are drawn as seen from the top.

## Verification

- A made-up board with parts on both sides and odd angles was built for a program that counts `y` up, for KiCad, and for Altium Designer. The view was compared with the export for every way to align a model: all vertices of the first are within 0.01 mm.
- Made-up KiCad and Altium Designer boards with WRL and STEP models gave the same vertices in the view as with 1.3.20. The parts of the KiCad board are within 0.06 mm of the GLB export of `kicad-cli` 10.
- Clicks and markers were checked in Chrome on both sides of a made-up board.
