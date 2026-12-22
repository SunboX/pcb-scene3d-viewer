# PCB Scene3D Viewer 1.3.26

Exported boards show the pictures of their 3MF models.

- GLTF and GLB files of a whole board contain the pictures of 3MF models and lay them onto the same faces as the 3D view. Until now these faces were white.
- A picture repeats, mirrors, or ends at its edge, and keeps sharp pixels, as the 3MF file states it. Models that use the same picture share it in the exported file.
- `PcbAssemblyGltfWriter` takes meshes with a `picture`: PNG or JPEG data, and the place of every vertex in it.

## Known limits

- STEP and WRL files of a board hold one color per mesh. Faces with a picture are white there.
- glTF knows PNG and JPEG only. Faces with other pictures, or with a missing one, stay white.

## Verification

- A made-up board with two 3MF models, one of them turned by 30 degrees, was exported in Chrome. Three.js draws the exported GLB with the pictures in the same place as the 3D view.
