# PCB Scene3D Viewer 1.3.20

The exported assembly is the same board as its source.

- Boards of KiCad, Altium Designer, and Gerber files count `y` down. The assembly export read them as if `y` pointed up, so STEP, WRL, GLTF, and GLB files held the mirror image of the board. Board, copper, and silkscreen are now turned over into the export axes, and models move with them without being mirrored themselves. CircuitJSON files of other programs count `y` up and stay as they were.
- Models on the bottom are turned onto their side of the board. Before, they were mirrored.
- GLTF and GLB files count in meters, as glTF 2.0 defines it. They held millimeters, so other programs showed a board 1000 times too large.
- GLTF and GLB models are read in meters with `y` up. They were taken as millimeters with `z` up.
- WRL models are read with their `Transform` nodes: translation, rotation, scale, center, and scale orientation, nested as the file has them. `Switch` and `LOD` nodes give the part that is shown, and `DEF` and `USE` are followed. The assembly export took the points of all shapes as they are.
- Models that only a component row names, such as model files next to an Altium board, are part of the exported assembly. Only the 3D view had them.
- The view and the export share the place of these models: they stand on the board and turn with their row. The view turned them the other way on Altium boards and let them float by half the height of the part.
- STEP files follow the clear text encoding of ISO 10303-21: entities of several types stand in brackets, and real numbers have a decimal point. The STEP reader of the viewer reported `Incorrect Syntax` and read the coordinates 25.4 times too large.
- Boards whose outline runs the other way are no longer inside out, and their top and bottom artwork is on the right side.
- Stitched parts of model archives follow the same axes.

## Scene Descriptions

A scene can state how it counts with `yAxis` (`up` or `down`) and `componentRotation` (`ccw` or `cw`, as seen from the top). Without these fields the coordinate system decides, see [the model format](model-format.md). The CircuitJSON adapter states both from the source of the rows.

## Compatibility

- Assembly files that earlier versions wrote as GLTF or GLB count in millimeters. Used as a model, they are now 1000 times too large.
- CircuitJSON rows state the unit of their GLTF or GLB file in `model_unit_to_mm_scale_factor`, and millimeters without it. This keeps its meaning. A row for a file in meters states 1000.
- Scenes that a toolkit builds itself give GLTF and GLB models in meters, as the format defines.
- Mirrored assembly files of earlier versions have to be exported again.
- The VRML loader of the 3D view ignores `center` and `scaleOrientation`. Models that use them are right in the export only.

## Verification

- A made-up KiCad board with parts on both sides, odd angles, and models with a scale, a turn, an offset, and `Transform` nodes was compared with `kicad-cli` 10. All parts are within 0.06 mm of its GLB export, in WRL, GLB, and STEP files.
- 287 embedded models of four open-source Altium boards were compared with the import of KiCad. View and export are within 0.1 mm.
- 263 different WRL files in VRML 2.0 gave the same boxes and triangles as the VRML loader of Three.js.
- A GLB file that KiCad wrote is read as a model in its true size and with its top up.
- KiCad and the STEP reader of the viewer load the exported STEP files without a syntax error and in true size.
