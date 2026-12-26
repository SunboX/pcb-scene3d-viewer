# Drawing large boards

A board can have thousands of pads, vias, and drills, and a single model hundreds of bodies. Every
mesh costs time in each frame, no matter how small it is, and every vertex costs memory. The
runtime therefore builds few meshes, without changing the picture.

## Equal meshes

`PcbScene3dMeshInstancer` draws pads, vias, and drill walls with the same geometry and material as
instances of one mesh. The factories return the same geometry for equal shapes. A mesh holds at
most 256 instances that lie close together, so parts of a board beside the view are still skipped.

A board has thousands of pads but only few different ones. `PcbScene3dPadOutlineResolver` turns the
outline of every pad back and compares it with the ones it knows. Points may differ by 0.001 mil,
because places on a board are rounded. Equal pads refer to the same `outlineRegions`, so messages
between threads contain a shape once, and everything that is worked out for it is worked out once.

`PcbScene3dCurveSegments` divides round corners and holes of pads and vias into as many pieces as
the round ends of tracks need. More would not be visible.

A via of CircuitJSON can have a row of its own and be a point on the route of a trace. Both state
the same copper, so only the row is built. The point on the route does not know whether the solder
mask is open there.

## Joined meshes

`PcbScene3dMeshMerger` joins the batches of the silkscreen and of the solder paste, and
`PcbScene3dModelMeshJoiner` the bodies of each placed model:

- Materials that differ only in their color become one, and the vertices take over the colors.
- Where surfaces lie in the same place, Three.js shows the one that it draws last. A mesh only
  joins an earlier one if nothing between them can lie in the same place.
- Meshes stay on their own if they are transparent, mirrored, or textured, if they move with the
  view, or if they have instances, bones, morph targets, or children.
- Each placed model has its own materials, because a selected part is highlighted through them.
  Placements of the same model share the joined geometry.
- Everything that looks at single bodies of a model, such as the repair of its place, comes before.

## Texts in outline fonts

A text in an outline font is a flat plane that shows a picture of its letters. Boards can have
hundreds of them, and the graphics card needs a texture for every picture and a draw call for it in
every frame. `PcbScene3dTrueTypeTextFactory` therefore writes the texts of a group side by side onto
sheets of at most 2048 by 2048 pixels, and one mesh shows all texts of a sheet.
`PcbScene3dTextSheets` gives every text its place:

- The lower left corners lie on a grid of 16 pixels. For views from far away the graphics card makes
  smaller versions of a picture, counted from there. So letters look the same in them as in a
  picture of their own. At least 8 pixels lie between two texts.
- Texts on the top turn over when the view is mirrored, each at its own place. Their sheets have
  a second geometry for that, and `PcbScene3dViewCompensation` takes the one that fits.
- Inverted texts and texts that are larger than a sheet keep their own picture.

## Picking

A click and every move of the pointer send a ray through the view. `PcbScene3dTriangleBlocks`
divides large meshes into blocks of 128 triangles, and the ray only looks at blocks that it meets.
The hits are the same as those of Three.js.

## Shapes with many holes

Three.js looks along the whole outline for each hole of a shape. That takes many seconds for a
board with thousands of drills. From 16 holes on, `PcbScene3dShapeGeometryFactory` builds the same
buffers itself. `PcbScene3dPolygonTriangulator` finds the connections between the holes and the
outline with an index. Its triangles are those of Three.js, except where holes reach outside of
the bounds of the outline. As in Three.js r188, the outline runs clockwise and every hole
runs counterclockwise, so the walls face into the holes whichever way the board was drawn.

Copper areas of the view, exported areas, and the bare copper that cuts the silkscreen are split in
the same way.

Triangles are only right if holes keep apart and stay inside of the outline. `PcbScene3dBoardPieces`
therefore joins holes that overlap, such as the slots of a milled curve, and cuts the ones that
reach the edge out of the outline. `PcbScene3dHoleUnion` does this on a grid of 1/1024 mil, because
the round ends of many slots meet in points that are too close to each other for exact numbers.
All other holes stay as they are.

## Drills in artwork and copper

`PcbScene3dPrismCutter` takes drills, pads, and other openings out of tracks, texts, and fills. It
splits a triangle only along the edges of an opening that the triangle meets. Copper ends exactly
there. The pieces of the silkscreen overlap by 0.025 mil, because the board would otherwise shine
through the seams between them as single pixels.

Areas of the silkscreen keep their own outline. Holes and pads that lie inside of it become holes of
the shape. `PcbScene3dPrismCutter` cuts everything that crosses the outline or another hole out of
the finished triangles, for pads of every shape.

A board can take millions of such cuts. The pieces therefore live in `PcbScene3dPolygonList`, two
buffers that all cutters fill again and again. An array for every piece would keep the garbage
collector busy.

Most pads and drills are never near anything that they could be cut out of.
`PcbScene3dSilkscreenReach` therefore leaves out openings without silkscreen, and
`PcbScene3dPrismIndex` only works out the planes of an opening when a triangle comes near it.
Tracks and arcs are built and cut a few thousand triangles at a time, so the progress follows the
work and no list ever holds the whole copper before it is cut.

An opening counts as a circle only if its points lie all around the center. The corners of a pad
or the ends of a track can be equally far from it, too, but long straight edges connect them.

## Order of loading

The first picture shows the board without its drills. A [worker](generated-geometry-workers.md)
builds the exact board and then the copper, while the silkscreen, the solder paste, and the models
load on the main thread. The artwork lets other tasks run whenever it has worked for 10
milliseconds, so the view stays usable. It does not wait for the next frame: a busy browser shows
only some of them and a hidden page none, and 0.6 seconds of work on a silkscreen took 2.2 seconds.

Copper joins the scene after the artwork, even if the worker is done before. Where surfaces have
the same depth, Three.js shows the one whose material was created last.
