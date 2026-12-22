# PCB Scene3D Viewer 1.3.34

Texts on copper are complete in the 3D view.

- Texts in an outline font on the outer copper layers are drawn with their font. They were left out, only texts in the stroke font were there.
- Outline texts on the top side turn the right way, on the silkscreen as well. A text at 90 degrees read downwards instead of upwards in scenes that count `y` down, as Altium scenes do.
- Texts in an outline font keep their alignment around their anchor, in the 3D view and in exported boards: left, center, or right, and first baseline, center, or top.
- Covered copper texts in the stroke font lie above the board at every thickness. At some thicknesses they were inside the board and could not be seen.
- Texts with the alignment `baseline`, also outline texts in exported boards, stand with their feet on their anchor. They were one twenty-first of their height too low.
- Covered copper texts have the finish of covered tracks.

## Known limits

- Exported files have outline fonts in the stroke font at the size of their own font, as before.
- An opening in the solder mask above a part of a text does not uncover it.

## Verification

- 208 texts of a made-up Altium board, in both fonts, on both sides, at five angles, and mirrored or not, were compared with the Altium import of KiCad 10. All of them stand on the same side, at the same angle, and are mirrored in the same way.
- All nine points of a text frame were compared with KiCad and with the PDF print of Altium Designer.
