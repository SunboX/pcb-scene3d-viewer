# PCB Scene3D Viewer 1.3.36

Small texts in outline fonts have their own color up to their edges in the 3D view.

- The picture of such a text had its color on a transparent ground. Transparent pixels are
  black, and the graphics card averaged them into the edges when it drew the picture smaller.
  Texts on covered copper became darker than the board around them, and silkscreen texts lost
  some of their brightness.
- The picture now only states where the letters are (`alphaMap`), and the color belongs to the
  material. Inverted texts work the same way with a filled ground.
- `material.map` of the meshes named `true-type-text` and `copper-outline-text` is empty now.
- `PcbScene3dTrueTypeTextFactory.buildGroup()` no longer names the option
  `invertedMaterialColor`, which had no effect.

## Verification

- One text was drawn in Chrome at four sizes on a ground of nearly the same color. As a colored
  picture 226 of 226 changed pixels were darker than the ground at a width of 40 pixels, with
  the coverage none was at any size.
