# PCB Scene3D Viewer 2.2.19

Views can give tracks and copper pours under the solder mask separate colors. Where a track crossed
a pour, jagged pieces of one color flickered through the other while the board turned. Both lay in
exactly the same plane, and the graphics card rounds the depth of every triangle on its own.

- Covered tracks, arcs and copper texts now lie 0.05 mil above pours of another color, on both
  sides of the board. They stay completely visible from every angle, as in the board editors.
- Copper of one color stays in one plane, so its inner edges remain hidden.
- Exported files, exposed copper and the silkscreen stay the same.
