# PCB Scene3D Viewer 1.3.19

VRML models of CircuitJSON boards have their true size.

VRML files (`.wrl`) state no unit. The loaders of the other formats turn millimeters into the mils of the scene, but the coordinates of VRML files were taken as mils as they are, and `model_unit_to_mm_scale_factor` was multiplied without that step. A model in millimeters became 39 times too small. A model of a KiCad board, which counts in tenths of an inch, became 100 times too small and could not be seen.

- The CircuitJSON adapter turns the millimeters that a row states for its VRML file into mils. The 3D view, the exported assembly, and stitched parts of model archives use the same placement, so all of them are right.
- A row without `model_unit_to_mm_scale_factor` states millimeters, for VRML files as for the other formats.
- The factor belongs to the file that the row names. A file of another format that the host delivers in its place counts in its own unit, and a VRML file from a part library in tenths of an inch.

## Compatibility

- STEP, 3MF, GLB, GLTF, OBJ, and STL models that the row names keep the scale they had. OBJ and STL files did not have the fault.
- Scenes that a toolkit builds itself still state the unit of VRML files in `modelTransform.scale`, counted in mils.
- Archives still hold the files of models unchanged.
- Rows of KiCad boards state 2.54 since `kicad-toolkit` 1.3.23. CircuitJSON files that an earlier version wrote state 1. Their VRML models are 2.54 times too small until the board is opened again.

## Verification

- Tests measure made-up bodies in the 3D view, with the VRML loader of Three.js, and in the exported assembly.
- A made-up KiCad board with eight parts was compared with the VRML export of `kicad-cli` 10: turned parts, parts on the bottom, and models with a scale, a turn, and an offset of their own. All VRML models have the size and the height of KiCad.
