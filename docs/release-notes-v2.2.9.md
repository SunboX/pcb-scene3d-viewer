# PCB Scene3D Viewer 2.2.9

The 3D view shows solder around connector pins even when the modeled metal ends inside the board.

- Each copper face gets its own check for a protruding pin or tab. A short tab can have a joint
  on one side while the other opening stays clear.
- A separate solid near the edge of a slot no longer prevents a joint around its lead. The viewer
  also recognizes leads made of several partial sections.
- Empty holes stay open. The change leaves surface pads, board colors and exports unchanged.
