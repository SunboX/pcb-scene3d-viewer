# PCB Scene3D Viewer 1.3.27

Copper lies on the board side and at the angle it has on the board.

- Turned pads of KiCad boards turn the right way in the 3D view and in exported boards. Parts on the top and pads with a hole were wrong.
- The 3D view turns the bottom face of pads the right way. Pads on both sides had mirrored angles there.
- Exported boards put tracks, arcs, and areas on the side that `layerId` states. Copper of the bottom and of inner layers lay on the top. Inner layers are now left out, as in the 3D view, because the board is one solid body.
- Pads without a hole have copper on the side of their layer only. Pads with sizes for every layer, as Altium boards state them, had it on both sides, and pads that state a bottom size only had it on the top as well.
- A drill beside the center of a turned pad lies in the exported copper where it lies in the board.
- Square pads stay square in exported boards when the source states an empty corner shape.

## Needs altium-toolkit 1.4.74

Altium scenes of earlier versions state reversed angles for pads on the bottom layer, because the viewer turned that face the wrong way. Use both versions together, otherwise turned pads on the bottom of Altium boards are wrong.

## Known limits

- Vias that do not go through the whole board still do so in exported boards.
- Slots of pads are drawn as wide as the pad when the CircuitJSON row states only `hole_width` and `hole_height`.
- The 3D view draws a drill beside the center of its pad in the center.

## Verification

- A made-up KiCad board with 48 pads on both sides, turned by 0, 30, 75, and 200 degrees, was compared with the copper outlines of KiCad 10. All 36 pads of either side match in the 3D view and in the export, apart from the drills named above.
- The pads of a real Altium board were compared with the Altium import of KiCad 10: all 112 turned pads on the top and all 16 on the bottom lean the same way. The export has 291 pads without a hole on the top and 88 on the bottom, where it had every pad on both sides.
