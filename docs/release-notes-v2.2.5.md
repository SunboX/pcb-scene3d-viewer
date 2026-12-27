# PCB Scene3D Viewer 2.2.5

A 3D model that is only a Git LFS pointer is reported as one.

- Git LFS stores large files outside of a repository and leaves a short pointer in
  their place. ZIP archives and folders made without Git LFS hold these pointers
  instead of the models.
- The message now names the pointer, the size of the missing file, and the remedy,
  `git lfs pull`. Until now, it depended on the format and did not tell the cause, for
  example `Importer returned no mesh payloads.` for STEP.
- This holds for STEP, WRL, STL, OBJ, GLTF, GLB, and 3MF, in the 3D view and in exports.
- Only files of up to 1024 bytes are looked at, so larger models load as before.
