# PCB Scene3D Viewer 2.0.2

No copper of inner layers shows up on the outer faces of a board. Copper areas follow this rule
since 1.3.35, and it now holds for the rest of the copper as well.

- SMT pads on inner layers are left out. Until now they lay on the top, in the 3D view and in
  exported boards.
- Thermal spokes lie on the face of their plane. Spokes of a plane on inner layers were drawn on
  the top, because their hole reaches it.
- Open copper on inner layers no longer cuts the silkscreen on the top.

## Compatibility

- Scenes keep their fields. `detail.pads` holds no entry for a pad on an inner layer.
- Copper that states no layer counts as copper on the top, as before.
