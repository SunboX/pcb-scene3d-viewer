# PCB Scene3D Viewer 1.3.21

The exported assembly shows the faces of the board and all of its bodies.

- `PcbAssemblyBoardArtwork` is new. It tells which area the pictures of the board faces have to cover, and puts them onto the exported board. Boards that count `y` down, boards away from the origin, and boards with several outlines get their pictures in place, and both faces read the right way round.
- GLTF and GLB files hold PNG and JPEG pictures only, as glTF 2.0 defines it. SVG pictures were written into the file, and other programs could not load them. They are left out now.
- Pictures keep their own colors. They were multiplied with the color of the board and came out too dark.
- Pictures do not repeat at the edge of the board and stay calm when they are seen small.
- Bodies that a board file describes itself, such as the extruded bodies of Altium Designer, are part of STEP, WRL, GLTF, and GLB assemblies. Only the 3D view and archives of single parts had them. The parts they belong to get no placeholder and no `component_model_missing` warning.
- Stitched parts of model archives include cones and spheres, not only extruded bodies and cylinders.
- `PcbAssemblyGltfValidator` reports pictures that are neither PNG nor JPEG as `gltf_image_type_invalid`.

## Compatibility

- Board meshes take `texture.bounds`, the area that both pictures cover. Without it a picture covers the extent of its mesh, as before.
- A host that passes SVG pictures to `PcbAssemblyGltfWriter` gets plain faces. It has to draw them as PNG or JPEG first.

## Known limits

- The copper of the exported assembly is unchanged. Pads and tracks that belong to one side can appear on both sides or on the wrong one, because the builder does not read all ways to state the side.
- Pads of KiCad boards on the top that are turned by an odd angle are turned the other way in the copper of the view and the export. The pictures are right.

## Verification

- Made-up boards that count `y` up and down, with one and several outlines and with bodies on both sides, are compared with the place of the bodies in the 3D view.
- GLTF and GLB files of made-up KiCad, Altium Designer, Gerber, and CircuitJSON boards were loaded with the loader of Three.js, and the pictures compared with the copper of the same file.
