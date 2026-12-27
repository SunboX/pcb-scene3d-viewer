# PCB Scene3D Viewer 2.2.12

Silkscreen now stops at the board outline in STEP, WRL, GLB and GLTF exports.
A label outside the board disappears. Lines, arcs, fills and letters crossing
an edge retain their printed portions, with closed walls at the cut.

- Both faces follow curved and concave edges, routed openings and separate board pieces.
- An independent board inside a panel opening keeps its own print.
- A rectangular board described by its center and dimensions uses that center
  when the file omits the minimum coordinates.
- Source artwork, the interactive view, copper and solder paste keep their existing behavior.
