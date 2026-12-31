# PCB Scene3D Viewer 2.2.27

The 3D viewer reads the solder mask color from each CircuitJSON board. Black
survives the transfer to the geometry worker, including when its RGB value
is zero. Boards with a missing or invalid color keep the default finish.

A color selected in the viewer still takes precedence. The surface of each
board in a panel keeps its own color, and the shared copper relief uses
the primary board's mask.
