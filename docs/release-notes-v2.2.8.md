# PCB Scene3D Viewer 2.2.8

Fine traces could turn into black streaks when you zoomed out to see the
whole board. The perspective camera now adjusts its near clipping plane to
the distance from the visible board and components. This keeps the solder
mask and the substrate at distinct depths.

The viewer reuses the measured bounds as you orbit and zoom. Moving or
hiding a component updates them. Close inspection and the orthographic
top and bottom views retain their original minimum clearance.
