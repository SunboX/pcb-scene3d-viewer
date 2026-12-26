# PCB Scene3D Viewer 2.1.8

The viewer now uses Three.js 0.188.0. Metal and solder mask can reflect more ambient light.

Drill walls face into the hole, even when both the board outline and its drill paths run clockwise.
The optimized geometry for boards with many holes now follows the same winding rules as
Three.js. The tests compare the geometry buffers and pick the inside of a drill on boards with
12 and 16 holes.

## Compatibility

The public entry points and options are unchanged. Applications that supply Three.js should
use 0.188.0 for the renderer and its add-ons. Static builds that copy individual modules need
to include the geometry utilities imported by the 3MF loader.
