# PCB Scene3D Viewer 2.2.32

What a board draws into its solder mask opens it. Lines, areas, and frames on
the mask layers bare the copper below them in the 3D view and in exported
assemblies. Before, only pads and vias opened the mask, so heat spreaders,
contact areas, and bare logos stayed under the color of the mask.

- `detail.maskOpenings` states these shapes, see `docs/model-format.md`.
- CircuitJSON boards, and with them KiCad boards, get the field from their
  notes on `F.Mask` and `B.Mask`.
- Covered vias become bare where such an opening holds all of their copper.
- Where a covered via lies partly in an opening, exported bare copper ends at
  the via. Two colors never share a place.
- Large outlines are compared with each other faster, with the same result.

Boards without such drawings stay the same. The body of an exported board keeps
the color of the mask where an opening holds no copper.
