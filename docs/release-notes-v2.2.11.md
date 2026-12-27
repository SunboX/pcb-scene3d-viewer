# PCB Scene3D Viewer 2.2.11

GLB files of exported boards are about two to twelve times smaller.

- Tracks whose ends meet are one body, on copper and on the silkscreen. Until now, every piece of
  a line was a body of its own with two round ends. Round lines have many short pieces, so the
  outline of a rounded rectangle alone took about 40 bodies.
- GLTF and GLB files hold equal corners of a body once. Until now, every triangle had three
  corners of its own, although most of them were the same.
- Tracks that lie exactly on another one, and dots at the end of a line, are no longer written
  twice.

| Board                                              | GLB before | GLB now |
| -------------------------------------------------- | ---------: | ------: |
| Made-up KiCad board with rounded rectangles        |     6.2 MB |  0.5 MB |
| Made-up KiCad board with 400 equal round parts     |     2.2 MB |  0.3 MB |
| KiCad sample board                                 |     9.7 MB |  4.2 MB |
| Gerber sample board                                |    10.6 MB |  4.7 MB |
| Altium sample board, 7,700 single silkscreen lines |    38.1 MB | 20.0 MB |

These sizes are without pictures of the board and without models, which take as much as before.

WRL files get smaller with the number of bodies. STEP files do as well, unless a board now has few
enough bodies for solids. It is then written as solids, which CAD programs such as FreeCAD show
and can measure, and its file can be larger than the one with triangles before.

The files cover the same places as before. For the boards above, 120,000 places near the edges of
all bodies were compared in GLB, WRL, and STEP files. More than 100 million places of random lines
and boards were checked against the distance to their tracks.

## Compatibility

- Entrypoints and options are unchanged.
- A joined line has the name of its first track, such as `copper-top-track-1`. The names of the
  other tracks of the line are no longer in the file.
- The steps of the progress still count every track.
- The indexes of meshes with up to 65,535 corners are of the type `UNSIGNED_SHORT`.
