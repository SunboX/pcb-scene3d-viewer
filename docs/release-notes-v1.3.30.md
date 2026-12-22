# PCB Scene3D Viewer 1.3.30

Models of CircuitJSON boards follow their whole rotation.

- `cad_component.rotation` counts around all three axes, in the 3D view and in exported boards. Until now only the turn around `z` was used, so a model that has to be tilted lay on the wrong side.
- Models on the bottom of boards from tscircuit and other programs stand the right way round. Their rows turn a part over by `y: 180` and count its turn the other way. The viewer turned the part over once more, around the other axis, so it came out 180 degrees off, and more when the part was turned.
- External placements know the optional field `tiltDeg` for models that do not stand upright on their side.

The angles are intrinsic `XYZ` angles in degrees, in the right-handed axes of the board with `z` out of the top side. Boards of KiCad, Altium Designer, and Gerber files look the same as before.

## Known limits

- A row with a rotation states the side too, as in tscircuit. A part on the bottom whose row says `{ x: 0, y: 0, z: 30 }` is not turned over. Without `rotation` the model follows its part.
- The generated body of a part without a model is not tilted.

## Verification

- 98 rotations as tscircuit composes them, on both sides, in the view and in the export, against `Euler` of Three.js with the order `XYZ`: no difference. Version 1.3.29 had 87 of them wrong.
- The order and the signs come from the code of tscircuit: `composeCadModelRotation` and `getFoldedCadComponentPlacement` in `@tscircuit/core`, and `getBaseCadRotation` in its 3D viewer, read on 2026-12-22.
- Models of made-up KiCad, Altium, and Gerber boards before and after: no difference.
