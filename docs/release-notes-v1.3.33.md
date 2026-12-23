# PCB Scene3D Viewer 1.3.33

Boards, copper, and silkscreen with notches have their own shape in every exported file.

- WRL files held faces with notches in one piece. VRML allows programs to fill such faces like convex ones, and many do, so that an L-shaped board became a full one. The files now hold convex faces only. Faces that are convex already stay whole.
- GLTF, GLB, and STEP files with triangles were filled beyond the outline when several corners lay on one line, as in combs and stepped outlines. The faces are now split with the triangulation that the 3D view uses for copper areas.
- The planes in STEP solids always look out of the body. They looked inwards when an outline started at a notch. Solids stay solids, with one face per side.
- The pictures of a board in GLTF and GLB files lie on their own side, also when the outline starts at a notch or with points on one line. They were missing or on the other side.

## Known limits

- Outlines that cross themselves have no defined area, and programs may fill them differently.

## Verification

- Sixteen made-up outlines as board, copper, and silkscreen, both sides, were read back from STEP solids, STEP triangles, WRL, GLTF, and GLB, STEP through the STEP reader of the viewer and WRL through the VRML loader of Three.js. All 480 faces cover their outline and nothing beside it, 105 did not before.
- 1500 random outlines give closed bodies with the area of their outline.
- The bodies of 80 real KiCad and Altium boards were compared by area. As triangles, 88 faces on 22 boards were filled wrong before; now one body differs by 0.16 percent, whose outline crosses itself in the source file. Splitting the faces of the KiCad boards took 1.6 instead of 59 seconds.
