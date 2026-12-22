# PCB Scene3D Viewer 1.3.29

OBJ models take their colors from the material file that they name.

- `PcbScene3dModelMaterialFiles.attach(sceneDescription, sessionAssets)` hands the `.mtl` files of a session to the OBJ models of a scene, for the 3D view and for exported boards.
- The `mtllib` statement decides which file belongs to a model, seen from the folder of the model. Until now a file of the same name from any other folder could take its place.
- A name that leads out of the project, such as an absolute path, stands for the file beside the model. The same holds for files that were chosen one by one and have no folders.
- Names with spaces and in quotes work. Another case counts when only one file fits.
- Raw model archives contain the material files that their OBJ models name.

A model without its material file stays gray, and so does one whose file cannot be read.

## Verification

- Made-up OBJ models beside material files of the same name in several folders, in the 3D view and in exported GLB, WRL, and STEP files of KiCad, Altium, and CircuitJSON boards.
