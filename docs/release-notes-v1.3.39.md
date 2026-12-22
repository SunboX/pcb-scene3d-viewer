# PCB Scene3D Viewer 1.3.39

Drilled pads with an outline of their own lie where CircuitJSON puts them.

- The points of `pad_outline` count from the `x` and `y` of the pad, and `ccw_rotation` turns
  the copper together with the drill and its offset. Until now they were read as board points, so
  the copper of such pads in files of other programs lay near the origin of the board, away from
  its drill. This holds for the 3D view and for exported boards.
- Boards that kicad-toolkit up to 1.3.45 wrote with board points are shown as before.

## Compatibility

- Needs circuitjson-toolkit 1.4.20 or later, which tells both kinds of rows apart.
- Scenes keep their fields.
