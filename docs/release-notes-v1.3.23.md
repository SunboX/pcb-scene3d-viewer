# PCB Scene3D Viewer 1.3.23

Exported boards hold their 3MF models.

- STEP, WRL, GLTF, and GLB files of a whole board contain the 3MF models that the 3D view shows. The export knew no 3MF and left such parts out, with a row in its diagnostics.
- The export reads the unit of the file, items and components with their matrices, objects in other model parts of the package, base materials, and color groups. Mirrored parts keep their faces outwards.
- The 3D view draws 3MF files in the unit that they state. It took every file for millimeters, so a file in inches came out 25.4 times too small.

## Known limits

- Textures of 3MF files are not exported. Their triangles are white, as those without a color.
- STEP and WRL hold one color per mesh. Triangles whose corners have different colors get one common color there, while GLTF and GLB keep the blend.
- Three.js, which draws 3MF files in the view, finds objects by their id alone. A package that uses one id in several model parts can look wrong in the view, but not in the export.

## Verification

- 28 3MF files of several programs, with up to two million triangles, were read in Chrome by the new reader and by Three.js. Number of triangles, extent, surface, and volume are the same for all of them.
- A made-up board gives the same vertices with a 3MF model as with the same body in WRL, on both sides and turned by 30 degrees.
