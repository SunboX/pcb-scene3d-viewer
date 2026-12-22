# PCB Scene3D Viewer 1.3.25

Exported boards have the colors of their models.

- GLTF and GLB files of a whole board were too pale. They state linear colors, but the writer got display values from most sources: WRL, OBJ, and 3MF models, bodies of the board file, the board, copper, silkscreen, and solder paste. STEP, GLTF, and GLB models were right already.
- WRL files of a whole board were too dark for STEP, GLTF, and GLB models, and STEP files were too pale for all other sources. Both have the right colors now.
- Assembly meshes have one color space: `color` and `vertexColors` count linear sRGB values. The new `PcbAssemblyColor` converts display colors.
- OBJ models with colored vertices are no longer darkened by the mean of these colors, neither in the export nor in the 3D view. Faces without colored vertices keep the default color.
- The 3D view draws OBJ models in the colors of their material library. They were too pale there as well.
- GLTF materials that state no color are white, as glTF defines it.
- STEP and WRL hold one color per mesh. A mesh whose vertices have different colors gets their mean there.

Pictures on the faces of a board are textures and stay as they were.

## Changed contract

`PcbAssemblyWrlWriter.write()` takes linear colors, as the writers for STEP and GLTF do. Callers with display colors convert them with `PcbAssemblyColor.fromDisplay()`.
