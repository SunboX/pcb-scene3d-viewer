# Drawing large boards

## Selected nets

The viewer builds a separate mesh of tracks, arcs, pads and vias using the
existing geometry worker. Pours stay in the background so that a ground plane
leaves the connections visible. CircuitJSON rows carry the original net name before the
worker drops the connectivity graph. Names used for selection leave the
solder calculation unchanged.

The normal depth test writes a stencil value for each visible surface.
Components, including their pins, mask both the cyan center and the blue rim.
The board covers parts on the far side. A separate camera-aligned mask of
the selected copper keeps the rim the same width on screen when zooming.
Turning off copper or clearing the selection restores the ordinary scene.
The highlight contributes nothing to hit tests, bounds or exported models.

The host can set `--scene-3d-net-core`, `--scene-3d-net-edge` and
`--scene-3d-net-veil` to CSS colors on the viewer. The numeric
`--scene-3d-net-opacity` controls the veil alone.

## Drawing cost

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

Boards count the letters of a text by their own widths. Browsers move pairs such as `AV` closer
together, which makes a line too narrow. `PcbScene3dOutlineTextLine` therefore adds up the widths of
the single letters, turns the moving of pairs off, and stretches a line that a browser still writes
narrower. Letters that are joined in writing, such as Arabic ones, are measured together.

`PcbScene3dInvertedTextArea` resolves the filled area of an inverted text for the view and for
exported boards, so both have it at the same place. It takes the area that the scene states and
measures the letters only if there is none.

## Models in mirrored views

A scene that counts `y` down is mirrored for the view, on `y` from the top and on `x` from the
bottom. Model files have right-handed axes of their own. Their frame therefore always differs from
such a board in `y`, whichever axis the view mirrors, and `PcbScene3dViewCompensation` turns only
that axis over. Models that are embedded in a board file and scenes that count `y` up do not
change with the view.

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
the same way. On a large outline with only strictly convex corners, no point can block the next
ear. The triangulator keeps the usual triangle order and checks the two neighboring corners
after each cut. If either becomes flat or turns inward, it indexes the remaining points.

Triangles are only right if holes keep apart and stay inside of the outline. `PcbScene3dBoardPieces`
therefore joins holes that overlap, such as the slots of a milled curve, and cuts the ones that
reach the edge out of the outline. `PcbScene3dHoleUnion` does this on a grid of 1/1024 mil, because
the round ends of many slots meet in points that are too close to each other for exact numbers.
All other holes stay as they are.

## Copper areas that overlap

Gerber files can hold thousands of copper areas that overlap. Below the solder mask, each of them
is drawn without what earlier ones cover already, so no place is drawn twice. An area is only
compared with the earlier ones whose sides touch its bounds. `PcbScene3dDrawnCopperAreas` finds them.
An area without such a side lies either beside an earlier one or completely in it, and is then drawn
whole or not at all. Most covered vias lie in a ground plane like this, and a comparison with
thousands of its corners would take milliseconds for each of them.

## Silkscreen at the board edge

The interactive 3D view clips the finished print on both faces. `PcbScene3dInkClipper` uses the
same contours and routed cutouts as the board body. Spatial indexes for the boundaries and the
triangulated board face are shared across batches. Ink away from an edge can be kept or dropped
as a whole. At an edge, the clipper intersects the ink triangles with the nearby board faces and
interpolates heights, normals and texture coordinates. Both orientations of a font sheet are
clipped in board coordinates before the camera moves.

The clipper runs before merging and fitting the ink to the surface. Both faces can
share a batch. Each ink triangle belongs to one side of the board's XY plane, so
the vertex shader can clip the far side using the camera position, or the view
direction in orthographic mode. This keeps raised print on the underside from
showing beyond the cut while the top faces the camera, and vice versa.

Assembly exports also stop the print at the board edge. `PcbAssemblySilkscreenClip` uses the
resolved substrate outlines in source coordinates. It checks the bounds of each widened stroke,
fill or letter against an index of the edges. At the boundary, polygon intersection keeps the
parts on each piece of the board. A cutout in a panel belongs to its own contour, so a separate
board inside it can still carry print. The face openings account for blind vias. Extruding the
remaining areas closes the walls at every new cut in STEP, WRL, GLB and GLTF files.

Both paths leave solder paste and the source artwork unchanged.

## Drills in artwork and copper

`PcbScene3dPrismCutter` takes drills, pads, and other openings out of tracks, texts, and fills. It
splits a triangle only along the edges of an opening that the triangle meets. Copper ends exactly
there. The pieces of the silkscreen overlap by 0.025 mil, because the board would otherwise shine
through the seams between them as single pixels.

Bare strokes are only open at the `holes` that they name. `PcbAssemblyDrilledStrokeOutline` turns
such a stroke into areas, so its holes have a wall. A track
is convex, like a round hole or a slot. `PcbAssemblyConvexCut` therefore follows both outlines from
one crossing to the next, which takes a sixth of the time of a general comparison. Arcs, and tracks
with several holes across their edge, need that comparison.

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

## Holes in exported boards

No body of an exported board may cover a hole, whichever row describes the hole.
`PcbAssemblyBoardHoles` collects the holes of pads and vias and the cutouts of all contours.
`PcbAssemblyOpenings` joins those that overlap. It keeps one set per face, because a blind via
opens only the face that it reaches. An opening counts only where the board is open itself.

`PcbAssemblyAreaCut` takes the openings out of areas, strokes, pads, via rings, silkscreen, solder
paste, and texts. It follows the outline of a shape from one opening to the next, so the new edges
are exactly those of the hole. Only edges that lie on each other need a general comparison of
polygons. A shape that covers no hole stays the same to the last digit.

`PcbAssemblyViaMeshBuilder` builds the plating of a hole as a wall of 1 mil around the drill.

CAD programs read a body as a solid only if its faces share all edges. The triangulation leaves out
points on a straight line, such as the corners of rectangular holes in a row, and
`PcbAssemblyTriangleSeams` puts them back. Above 5,000 faces, STEP files hold triangles instead of
solids, which some CAD programs such as FreeCAD do not show. `PcbAssemblyFlatFaces` therefore joins
the triangles around the holes to one flat face with inner edges.

## Lines in exported boards

Files state lines piece by piece, and round ones have many short pieces.
`PcbAssemblyTrackLines` finds the tracks of one face and width whose ends meet, in any order and
direction, and the export builds one body for all of them. It carries the name of the first track.
Where more than two tracks meet, the line follows the order of the file.

`PcbAssemblyLineOutline` follows both sides of the line. A bend of up to 15° has one corner on each
side, and a sharper one is round on its outer side, like the ends. A closed line has a hole, unless
it is so wide that it covers all inside of it. The outline is only right if it does not touch
itself. A line that crosses itself or comes too close to itself is therefore stated as several
areas, which overlap at their round ends as single tracks did before. An area has at most 256
tracks, because larger ones take much longer to be split into triangles.

The triangles of a flat face have the same direction, so most of their corners are the same.
`PcbAssemblyGltfCorners` finds them, and GLTF and GLB files hold each of them once.

## Order of loading

The first picture shows the board without its drills. A [worker](generated-geometry-workers.md)
builds the exact board and then the copper, while the silkscreen, the solder paste, and the models
load on the main thread. The artwork lets other tasks run whenever it has worked for 10
milliseconds, so the view stays usable. It does not wait for the next frame: a busy browser shows
only some of them and a hidden page none, and 0.6 seconds of work on a silkscreen took 2.2 seconds.

Copper joins the scene after the artwork, even if the worker is done before. Where surfaces have
the same depth, Three.js shows the one whose material was created last.

## Light and surface finishes

The interactive view lights both faces of the board with neutral light. A small panorama of
studio lights supplies reflections. The viewer generates it in memory and keeps the background
transparent. Three.js filters the panorama for each surface roughness. On devices without a
floating-point color buffer a stronger ambient light supplies the fill instead.

Exposed copper, pads and copper lettering share a finish. Covered traces keep the finish of
the solder mask. For color-only models the viewer reads the display RGB of the source
without changing its linear values. Dark epoxy and colored plastic scatter light broadly.
Medium and light neutral grays suggest metal, as do gold tones. White ink and the default
gray for missing colors stay nonmetallic. Neutral tone mapping preserves bright reflections.
Dark plastic bypasses its black offset so that edges remain visible. At close zoom a fine,
model-space grain varies the reflection of plain, opaque parts. It fades with distance
and does not require UVs, an external texture or a postprocessing pass.

Before batching, the viewer checks model parts against exposed lands on the mounting face.
A narrow through pin or a part resting on a pad takes a metal finish regardless of its color.
For rows of leads that share a material, the test weights the area of triangles at the board
surface. Pins that share one part count as contacts when the part crosses the board inside
plated holes. Confirmed contacts also count as gold in pale tones that a body could share with
beige plastic. Neutral light grays count as tin. Dark and colored parts on a pad are often a
housing, so they keep a broader, duller reflection. CAD models often draw a pin in several
parts, of which only one meets the board. The other parts take the same finish if they have exactly
its color and none of their pieces is thicker than a confirmed contact.

Soldered mounting tabs can belong to a folded metal shell. In a grouped model the
viewer follows connected faces of the same inferred silver across draw groups.
A sheet that encloses the insulating body in all three axes retains the satin finish
of a shield. The insert must span at least a third of the sheet along each axis,
so a small marking cannot turn a bent pin into a shield. A shared buffer view
assigns the finish to the shell triangles alone. Separate pins in the same group
keep their reflections, and the original triangles still determine solder joints.

Gold and tin on components have no diffuse share and reflect a second small panorama with soft
bands. An upright pin shows only a few degrees of its surroundings, so the bands give its flat
sides a gradient. Tin reflects all colors alike and takes a smaller part of this light, otherwise
the bands would turn white. Without a floating-point color buffer, gold keeps the finish of exposed
copper, and tin scatters light more broadly. Existing reflectance maps and transparent
optical materials take precedence. Explicit Phong properties remain in place outside contacts.
On a dark package, a small round depression can share a material with the metal leads.
The viewer checks that the rim belongs to the package roof and the pocket closes below
it. Only those faces receive a matte copy of the case finish. Open holes, separate
contacts and textured markings keep their materials. These estimates affect the
interactive view. Exports keep the original geometry and colors.

The first visible opaque component enables one filtered shadow map. Moving the camera on the
same side reuses the map. A change of side, placement or visibility updates it. The two
directional lights exchange sides at the board plane, so either face can use the same target.
The generated board, copper, complete board assemblies and translucent parts receive shadows.
Only opaque component bodies cast them. Cured ink receives light and shadows. Selection
outlines stay unlit.

## Board surfaces and printing

The perspective camera moves its near plane away from the eye as the board
recedes. This keeps the mask and substrate at distinct depths even in a
whole-board view. The camera uses the distance to the bounds of the board
and its visible components, allowing room for the corners of the viewport. Orbiting
and zooming reuse those bounds. Close inspection and the orthographic
presets retain the 10 mil minimum clearance.

The interactive view uses the substrate as its datum on each side. In order of increasing
outward distance, the surfaces are bare substrate, mask on substrate, exposed copper and
mask on copper. `PcbScene3dSurfaceStack` holds the display heights in mil. Under the
mask, routes, arcs and pours use one plane and one finish on each face. This hides
their internal boundaries while preserving the etched gaps between them. Explicit
per-view track and pour colors still take precedence over the shared default.
The mask rims and cut walls form the silhouette in both the preview and the
drilled board. The separate line outline remains available to callers of
`buildBoardOutline` but the runtime leaves it out of the shaded scene.
The viewer
uses the original mask color to determine its hue. As the two strongest RGB channels
approach the same value the shading shifts toward a neutral blend.

Two colors in one plane would flicker through each other, because the graphics card rounds
the depth of every triangle on its own. If the color of pours differs from that of covered
routes and texts, these therefore rise by `PcbScene3dSurfaceStack.routeRise`, 0.05 mil. A route
stays visible where it crosses a pour, as in the board editors.

At a positive pad clearance the mask tapers into the recess for up to 5 mil. Intentional windows
remain open. Copper crossing a window is split at the actual mask boundary. Constant
depth priority keeps internal walls of overlapping traces and pads below their top faces.
The viewer computes the normals of covered copper pours once, after cutting the openings
and setting the relief height. Only the upper corners of the side walls get a rounded
reflection. The broad faces remain flat.

Open via rings and plated pad sleeves use the finish of the exposed copper. The
viewer records both pad heights at the drill position before combining instances.
Each end of the sleeve meets its own pad face. Its outer facets are tangent to the
drill circle so that differing pad rotations and polygon resolutions leave no gaps.
At each exposed mouth a tangent quarter circle joins the copper face to the bore.
The radius is at most 0.45 mil and decreases for narrow lands, small holes and short
spans. The straight bore keeps its diameter. Buried ends retain a square edge.

Covered vias have their own annular surface on each reached face. The trace ends flush
against the outer contour. The lacquer curls into the bore over a small raised lip.
Open faces retain the metal finish. The board edge is shaded in board coordinates, with
layers and fine fibres that fade with distance. Each side contributes a local tint from
its mask wherever that film reaches the cut. The separate mask caps of an assembly
supply their live colors independently. When a view specifies a custom covered pour
color, the renderer samples the nearby coated copper on each face up to half the
board thickness inward, capped at 36 mil. This allows for the narrow gap between
copper and a cut. A two-sided coverage map (at most 2 MiB) uses the same triangle
rasterizer as the printed artwork. Editing the colors reuses this map. The tint
fades towards the center of the core. The effect leaves plated walls, source
colors and board dimensions alone. The visible fibres and ridges are an illustration
of surface texture and do not encode a manufactured layer count.

The printed strokes have a rounded crown, irregular shoulders and a restrained satin
finish. Filled areas have a raised edge. Raster glyphs use their own coverage for the
surface normals. Once copper and artwork are ready, a temporary two-sided height field
seats the print on the highest surface under each triangle, including via lips. Wide
triangles can bridge narrow depressions. This conservative fit prevents copper or paste
from breaking through the ink.

## Component seating

Near-surface models sit on exposed copper, independently of film and printing height.
For an individual SMD package with three or more independent supports the viewer can
correct a small tilt using the undersides of its own terminals. A rigid correction
requires a consistent plane within two degrees, clearance for the body and no explicit
tilt. Through pins, raised standoffs, shared geometry and placement adjustments retain
their intended offsets.

## Solder joints in the interactive view

A placement can supply one indexed joint mesh in board coordinates. The copper group owns
this mesh. The viewer hides it with the placement or the copper layer, and while the model
has a manual offset, rotation or scale adjustment. Resetting that adjustment restores the
joints. Picking and exports continue to use the original geometry.

The viewer checks the geometry of opaque populated parts against exposed lands on the same
face. A known component owner must agree with the placement. All joints use the same neutral
tin finish. Pad coordinates determine a small variation in fill and wetting direction that
survives camera motion, changes in load order and reloading the board.

- The viewer measures a through lead separately for each exposed face. The section lies
  halfway between that copper face and the center of the board. A lead that ends inside
  the barrel can supply a joint where it protrudes. A nearby solid cannot displace a
  complete pin section. If a lead consists of several open pieces, the viewer checks
  whether their combined edges form a usable section. Radial profiles approximate the
  Young–Laplace equation without gravity. The viewer smooths neighboring profiles around
  stamped or square leads and limits their rise to the exposed lead length. The nominal
  contact angle of 22 degrees is a representative lead-free example from
  [Krammer, Varga and Dušek](https://doi.org/10.1108/SSMT-11-2016-0032).
- An SMD terminal provides its footprint at the copper surface, including a small clearance
  for solder. Each profile is a circular arc. The local upper faces of the metal limit the
  rise along a bent lead. Separate heights on opposing rows of the same mesh are supported.
  A recessed edge contact supplies an open profile instead. Its front edge distinguishes a
  half hole from a closed via farther into the module.
- Static models can supply contacts through explicit pin sections or opposing rows of
  owned pads along a body. Multiple pieces belonging to one component share the result.
- A shallow deposit follows an exposed SMD land without a usable contact profile,
  including polygonal lands. A separate drill that overlaps the land cuts through the
  deposit. A plated hole stays open on both faces unless the viewer finds a matching
  pin with a closed cross section. This decision is independent for each hole.
- Population and ownership come from the scene. The viewer excludes declared DNP,
  mechanical features, test targets, registration marks and mask-only windows. Without
  a model or population record, an assigned SMD terminal can still receive a
  deposit. A standalone board cannot establish which variant was assembled.

These are real-time visual estimates. For comparison, the
[Surface Evolver gull-wing example](https://kenbrakke.com/evolver/gullwing/gullwing.html)
solves a surface-energy problem with specified volume and contact conditions. The viewer
does not measure deposited solder volume, simulate reflow or assess joint quality.
