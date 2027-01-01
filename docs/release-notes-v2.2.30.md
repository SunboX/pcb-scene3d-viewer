# PCB Scene3D Viewer 2.2.30

Copper under the solder mask of exported assemblies has the tint of the
mask, as in the 3D view. Tracks, arcs, pours, copper lettering, covered
pads, and tented vias were golden in STEP, WRL, GLTF, and GLB files before.

Bare copper keeps its metal finish: pads, bare vias, and whatever lies in an
opening of the mask. What tracks and pours leave in such an opening is a
body of its own, named `copper-top-bare-1` or `copper-bottom-bare-1`. A via
with a mask on one face only is exported in two halves. Shape and place of
the copper stay the same.

Boards without a mask color get the tint of the default green. Scenes that
say nothing on their mask keep golden copper. The colors passed as
`boardColors` still take precedence.

`PcbScene3dMaskCoveredCopperMaterial` is part of the `scene3d` entry point.
Its `resolveColor(mask)` returns the color of copper under a mask.
