# PCB Scene3D Viewer 2.2.25

Texts in outline fonts are as wide in the 3D view as in Altium Designer. Browsers move pairs of
letters such as `AV` closer together. Altium Designer does not, so these texts were too narrow in 3D.

- Letters follow each other by their own widths, on silkscreen and on copper. Lines that are
  centered or aligned to the right keep their alignment.
- Browsers that cannot do without moving pairs, or that replace letters such as `fi` by a single
  sign, get the same width.
- Letters that are joined in writing, such as Arabic ones, are drawn as before.
- Stroke texts, exported boards, and the public API stay the same.

On 58 Altium boards, the width of all 1,151 texts now differs from the board drawing by less than
0.04 %. Before, 20 of them were more than 1 % off, and the widest difference was 4.4 %.
