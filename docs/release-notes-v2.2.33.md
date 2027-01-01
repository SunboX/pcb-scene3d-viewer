# PCB Scene3D Viewer 2.2.33

Texts on the solder mask layers open the mask with their letters, in the 3D view
and in exported assemblies. Before, only lines and areas did.

- `detail.maskTexts` states these texts, see `docs/model-format.md`. Texts of
  CircuitJSON rows on `F.Mask` and `B.Mask` come from there as well.
- A text can state the shape of its letters as `letterOutlines`. CircuitJSON rows
  state it as `letter_outlines`, which kicad-toolkit fills since 1.3.92.
- When the same text in an outline font also stands on the copper, that copper
  text is bare as a whole, in its own font.
- Other letters of outline fonts are written in the stroke font at their size, as
  in exported texts.
- Inverted CircuitJSON texts open nothing, since their rows do not state the
  frame around their letters.
