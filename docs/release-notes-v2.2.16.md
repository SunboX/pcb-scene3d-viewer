# PCB Scene3D Viewer 2.2.16

Dense copper pours build faster when a board first opens in 3D. The viewer cleans
coordinates as it reads them and computes lighting normals once the copper has
its final shape. It skips spatial searches while every corner is strictly convex
and resumes them as soon as a corner could block a triangle.

On a generated pour with 10,000 corners, median build time fell from 46.6 ms
to 22.5 ms over 20 fresh processes per version on the same machine. This measures
the copper mesh alone. The comparison preserved triangle order, openings, side
walls and shading. The public API and project formats remain unchanged.
