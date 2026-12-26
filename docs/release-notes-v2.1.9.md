# PCB Scene3D Viewer 2.1.9

A controller can now use a custom palette for one view of a board. Set
`boardColors` to choose the solder mask, board edge, covered tracks and
copper pours independently. Curved and straight tracks share a color on
both faces. The palette applies to the initial board and to the finished
geometry from the worker, including boards with multiple contours.

The controller keeps the source scene for export. The defaults remain in
effect when no colors are supplied. The component materials, silkscreen
and exposed contacts retain their own colors.

See the [controller options](api.md) for all four fields. This release
continues to use Three.js 0.188.0.
