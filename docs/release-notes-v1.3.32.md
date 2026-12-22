# PCB Scene3D Viewer 1.3.32

Texts of a board are readable in exported boards.

- Texts on silkscreen and copper were blocks of the size of their first letter. STEP, WRL, GLTF, and GLB files now hold the letters, at the place, angle, and side they have in the 3D view.
- `PcbAssemblyBoardArtwork.apply()` leaves the bodies of texts out where a picture of the board shows them, so that no text appears twice.
- Letters that are not as wide as high have the right size, in the 3D view as well. Their width was taken for their height.
- Texts of areas that already hold their inverted text are not written a second time.

## Known limits

- Texts in outline fonts, as Altium boards have them, are written in the stroke font at the size of their own font. The files hold no shapes of these fonts.
- Letters have many faces. STEP files change from solids to triangles above 5000 faces, and about ten short texts reach that already.

## Verification

- A made-up KiCad board with ten texts on silkscreen and copper of both sides, turned, mirrored, with two lines, and in wide letters, was compared with the text shapes of KiCad 10. Every text covers the same area to at least 99 percent.
- The texts of two real Altium boards lie where the Altium import of KiCad 10 puts them.
