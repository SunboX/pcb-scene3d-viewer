# PCB Scene3D Viewer 2.2.29

Exported assemblies have the solder mask color of the board file. The 3D
view already showed it, while the board in STEP, WRL, GLTF, and GLB files
stayed green. Each board of a panel keeps its own color.

Boards without a color stay green as before. A `boardColors.surfaceColor`
passed to the builder still takes precedence.
