# PCB Scene3D Viewer 2.2.20

Copper tracks, lettering and pads can flicker over copper pours in a GLB
viewer when they share the same depth. Plated holes can show parts of the
drilled board wall for the same reason.

Pass `separateCopperSurfaces: true` to `PcbAssemblyGeometryBuilder.build`
for a display export. On both faces, routes and copper lettering stand
6.35 µm above pours and pads stand 12.7 µm above pours. Via plating moves
up to 6.35 µm towards its drill axis, even when other holes split it into
several pieces.

The option defaults to off. Existing users and CAD exports keep their
original dimensions. The interactive viewer is unchanged by this option.
