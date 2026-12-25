# PCB Scene3D Viewer 2.1.5

Boards with many pads open up to three times faster in 3D, and their GLB files are much smaller.

## 3D view

- Pads with equal outlines share one shape, however they are turned. Until now, every pad that was
  neither round nor rectangular had a shape of its own, which was built, sent, and drawn thousands
  of times.
- Only the pads and holes near the silkscreen are cut out of it.
- Pads, drills, and tracks near a place are found much faster, and round ends of tracks that lie
  below a pad are no longer built.
- The silkscreen no longer waits for the next frame each time it has worked for 10 milliseconds.
- Round corners and holes of small pads and vias get as many pieces as anyone can see, no more.
- A via that has a row of its own and also lies on the route of a trace is built once.
- `overall`, the finished share of the loading time, counts the holes of pads as well, and tracks
  count when they are finished and not when they are collected.

The silkscreen of a board with 16,000 pads takes 0.5 instead of 1.6 s, its copper 1.0 instead of
3.6 s, and its scene 0.2 instead of 2.0 s to reach the page.

## Exports

- Meshes of equal shape and look are written once in GLTF and GLB files. Each one has its own name
  and place as before. A board with 5,000 rounded pads on each side takes 1.3 instead of 178.8 MB, a
  large board with 7,000 different pads and 19,000 tracks 108 instead of 484 MB.
- A via that has a row of its own and also lies on the route of a trace is in files of every format
  once. Until now, it was there twice.

## Corrections

- Copper under the solder mask ends below a pad whose copper lies beside its hole, also when the
  pad is turned. Until now, it ended at the place where the pad would lie without the turn, which
  left a gap in tracks.
- Pads on inner layers no longer count for the size of the simple body of their part.

## Compatibility

- Entrypoints, options, and return shapes are unchanged.
- `PcbScene3dCircuitJsonAdapter.sceneRows()` is new. It selects the rows of a model that a scene is
  built from, so that an app has to send less to a worker.
- `outlineRegions` of equal pads are the same object. Copy them before you change them.
- Nodes in GLTF and GLB files can have a `translation` and refer to the mesh of another node.
