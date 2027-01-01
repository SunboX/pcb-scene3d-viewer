# Model Format

The viewer consumes a normalized PCB 3D scene description. Format-specific
toolkits are responsible for creating this data.

## Top-Level Shape

```js
{
    sourceFormat: 'altium' | 'kicad' | string,
    coordinateSystem: 'kicad-3d-y-up' | undefined,
    yAxis: 'up' | 'down' | undefined,
    componentRotation: 'ccw' | 'cw' | undefined,
    board: {
        widthMil,
        heightMil,
        thicknessMil,
        minX,
        minY,
        centerX,
        centerY,
        segments,
        surfaceColor,
        edgeColor,
        viewColors: { surfaceColor, edgeColor, coveredTrackColor, coveredFillColor } // optional display overrides
    },
    components: [],
    externalPlacements: [],
    boardAssemblyModel: null,
    detail: {
        pads: [],
        tracks: [],
        arcs: [],
        fills: [],
        vias: [],
        polygons: [],
        copperTexts: [],
        maskOpenings: [], // optional
        maskTexts: [], // optional
        silkscreen: {
            top: {},
            bottom: {}
        },
        paste: {
            top: {},
            bottom: {}
        }
    }
}
```

All dimensions are in mils. The runtime centers board detail around
`board.centerX` and `board.centerY`.

`yAxis` and `componentRotation` tell the view and the assembly export how the scene
counts, so that neither shows the mirror image of the board. `yAxis` is the direction of `y` as
seen from the top. Without it, scenes in `kicad-3d-y-up` and `circuitjson-mm` count
`up`, and all others `down`. `componentRotation` is the sense of
`components[].rotationDeg` as seen from the top. Without it, rows turn from `x`
towards `y`. Rotations of `externalPlacements` always count counterclockwise.

A component row can name its model itself in `externalModel`. It is shown and
exported when no external placement belongs to the same component. The row states
the center of the body, and the model stands on the board below it.

Texts state `yAxis: 'up'` when their rows count `y` up. Their glyphs and angles then
follow the axes of the scene.

## Components

Components describe fallback package bodies and selection metadata:

```js
{
    designator: 'U1',
    value: 'LM358',
    mountSide: 'top',
    rotationDeg: 90,
    positionMil: { x: 0, y: 0, z: 90 },
    boardPositionMil: { x: 500, y: 500, z: 0 },
    footprint: 'Package_SO:SOIC-8',
    pattern: 'SOIC-8',
    source: 'library',
    body: {
        family: 'ic',
        sizeMil: { width: 200, depth: 300, height: 60 }
    },
    externalModel: null
}
```

`componentKey` is optional and tells components apart that share a designator,
such as logos or footprints without a number. External placements and static
bodies of such a component state the same `componentKey`. Selection, highlight,
transform adjustments, and the exchange of fallback bodies go by the key, the
inspector shows the designator. Without the field the designator is the key. The
CircuitJSON adapter writes the `pcb_component_id` into it where a designator is
repeated.

`value` is optional text such as `10k` or `100n`. The selection inspector shows
it directly below the designator and leaves the row out when it is missing or
empty. The CircuitJSON adapter reads it from the source component: the display
label first (`display_value`, `display_resistance`, `display_capacitance`,
`display_inductance`, `display_max_resistance`), then the electrical fields.

`footprint` is the optional footprint name that the inspector shows as pattern.
A scene without the field falls back to `pattern`, and an empty `footprint`
leaves the row out. The CircuitJSON adapter reads it from the placed KiCad
footprint or from the source component (`footprint`, `footprint_name`). Its
`pattern` holds the part type such as `simple_pin_header`, which names raw model
archives and helps to tell connectors apart when their models are placed.

## External Placements

External placements describe STEP, WRL, 3MF, GLB, GLTF, STL, or OBJ model
instances:

```js
{
    designator: 'U1',
    mountSide: 'top',
    rotationDeg: 90,
    positionMil: { x: 0, y: 0, z: 31.5 },
    bodyPositionMil: { x: 500, y: 500 },
    bodyRotationDeg: 0,
    modelTransform: {
        rotationDeg: { x: 90, y: 0, z: 0 },
        offsetMil: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        originPositionMil: { x: 0, y: 0, z: 0 },
        originAlignment: 'center_of_component_on_board_surface',
        objectFit: 'fill_bounds',
        boardNormalDirection: 'z+',
        targetSizeMil: { x: 200, y: 300, z: 60 }
    },
    bodyOpacity: 0.5,
    externalModel: {
        origin: 'session',
        name: 'soic-8.step',
        relativePath: 'packages/soic-8.step',
        format: 'step',
        sourceUrl: '/models/soic-8.step',
        resolvedUrl: 'https://assets.example.invalid/models/soic-8.step',
        file: File
    }
}
```

The view and the assembly export align models by the same steps, in this order:
`scale` and `rotationDeg`, `boardNormalDirection` turned to the top, the point of
`originPositionMil` or `originAlignment` moved to the origin, `targetSizeMil` with
`objectFit`, and `offsetMil`. Bounds are those of all meshes of the file together.

The aligned model then takes its place on the board, again in the same way for
both: `tiltDeg` of the placement, the side (on the bottom a model is turned over
around its `x` axis), `rotationDeg` of the placement, and `positionMil`. `tiltDeg` is
optional and holds the angles `{ x, y, z }` of a model that does not stand upright
on its side, in degrees. They are intrinsic `XYZ` angles, right-handed with `z` away
from the board: the matrix is `Rx * Ry * Rz`, as `Euler` of Three.js reads the
order `XYZ`.

A model that states its origin keeps its height. So do models of CircuitJSON boards
that count `y` up, because their rows state the position in space. Other models are
seated on the board. A placement can ask for this with `seatOnBoard: true`.

VRML files state no unit. The viewer takes their coordinates as mils, so the
builder of a scene has to state the unit in `modelTransform.scale`: a file in
tenths of an inch, as KiCad and its libraries use them, needs a scale of 100.
The viewer turns the other formats into mils itself: coordinates of OBJ and STL
files count as millimeters, those of GLB and GLTF files as meters with `y` up, and
STEP and 3MF files state their unit. The
CircuitJSON adapter works the scale of VRML files out, see
[CircuitJSON usage](circuitjson.md).

OBJ models can carry sidecar material libraries in `resources`, `relatedFiles`,
`assets`, or similar metadata collections. The `mtllib` statement names the file from
the folder of the model. A file with a path (`relativePath` or `source`) has to lie
there, one without a path has to carry that name as `uri` or `name`. Names that lead out
of the project and models without a folder take the file beside the model. Another case
counts when only one file fits. Without its file a model keeps the default gray.
OBJ diffuse, ambient, specular,
shininess, alpha, and vertex colors are preserved in the parsed mesh metadata.
WRL, OBJ, MTL, and 3MF files and body colors of a board state display colors (sRGB),
GLTF and GLB files linear ones, and the STEP importer turns the display colors of STEP
files into linear ones. Assembly meshes hold linear colors for all of them. A color of
the material and colors of the vertices multiply.
GLTF/GLB material alpha, mesh opacity, and `COLOR_0` vertex colors are
preserved in imported and exported GLTF/GLB materials and primitives.
3MF files are read with their units, the matrices of items and components, all model
parts of the package, base materials, color groups, and pictures. GLTF and GLB exports
hold the pictures. STEP and WRL exports hold one color per mesh and leave such
triangles white, as do pictures that are missing or neither PNG nor JPEG.
GLTF/GLB import consumes triangle primitives and ignores unsupported primitive
modes such as points or lines. Remote `.gltf` files can reference external
`buffers[].uri` sidecars; when URL-backed model loading is enabled, the loader
resolves those sidecars relative to the `.gltf` URL and fetches them with the
same cache, timeout, and auth-header policy. This also works when the main model
path is project-relative. Resident GLTF JSON uses already attached buffers and
fetches only missing sidecars when an explicit policy is configured.

Canonical document/session asset resolution attaches safe project-relative
GLTF BIN, OBJ MTL, and WRL texture companions directly. WRL textures are encoded
as data URIs before parsing. Unmatched texture URLs become inert unless the host
supplies an explicit fetch policy, so Three.js cannot perform an implicit
network request.

Resolved model URLs are not fetched by default. Hosts that want URL-backed model
loading must provide an explicit fetch policy through
`PcbScene3dController`/`PcbScene3dRuntime` `modelLoaderOptions`,
`PcbScene3dExternalModels.loadIntoScene({ modelLoaderOptions })`, or
`PcbAssemblyModelMeshLoader`. Use `authHeaders`, `fetchTimeoutMs`, and a
caller-owned `modelCache` when remote model requests are enabled. Successful
STEP/STP, WRL/VRML, and 3MF requests share that cache; rejected requests are
evicted so callers can retry. Embedded `payloadText`, `text`, `payloadBytes`,
`bytes`, canonical string/binary `data`, and browser `File`/`Blob` values are
loaded without enabling network access.

Content that is a Git LFS pointer instead of a model is rejected before any importer
reads it, with a message that names the file and `git lfs pull`.

Static `authHeaders` are origin-bound to the main model URL and are not copied
to cross-origin GLTF buffers or WRL textures. Use
`authHeadersForUrl(url, { mainUrl, sameOrigin, label })` for an intentional
per-resource exception. Network scopes default to 128 MiB per resource, 256
resources, and 512 MiB aggregate across main models and sidecars. Configure
`maxModelBytes`, `maxModelResources`, and `maxModelTotalBytes` to adjust those
bounds.

Within one scene, model groups and ZIP deduplication use exact canonical project
paths, retained source streams, or asset IDs before falling back to checksums and
names. Two different directories may therefore contain the same basename without a
collision, while repeated placements of one exact source reuse parsed geometry.
Other boards use the same paths, streams, and IDs for different models. What may
outlive a scene is therefore not keyed by them: a STEP loader reuses a model with the
same content, whatever its name is, and `modelCache` a download from the same URL.
Canonical/session asset aliases resolve exact case-sensitive paths first. A
case-insensitive fallback is accepted only when unique, preventing collisions
between files that differ only by case.

A file is also found by its name alone, which helps boards whose paths are out of
date. Footprints from part libraries often name their model without a folder, and
authors add a second row with the right path. ECAD programs skip the first row, as
no file lies there. `CircuitJsonLeftoverModelRows` therefore leaves out rows of a
part that another row replaces:

- One file lies in one place. If differing rows of a part lead to the same file,
  the one that agrees best with its place counts. Rows that state the same path,
  or two names under which the file is known, all count.
- A row that is found by its file name only does not count if another row of the
  part leads to a file in its folder.

A part whose only row is found by its file name keeps that model.

Raw model archives use one unique pattern directory per source. The main file
keeps its original source basename, and safe relative GLTF buffers/images, OBJ
resources, and WRL textures are emitted beneath the same directory so their
references remain usable after extraction.

When `projectBaseUrl` is provided to the CircuitJSON adapter, package-style
model paths such as `node_modules/package-name/path/to/model.step` are resolved
to `/package_files/download` on the project origin with
`package_name_with_version` and `file_path` query parameters. Package download
file paths are normalized under `dist/` unless they already start there. This
only records a resolved URL; fetching still requires an explicit loader/export
fetch policy.

CAD placements can request procedural bounding-box output with
`show_as_bounding_box: true`. The adapter marks those placements with
`renderAsBoundingBox: true`, copies `size`/`model_size` into fallback body
dimensions when present, and the assembly geometry builder skips external model
loading for that placement.

When package footprint text is available, fallback bodies can derive simple
package-specific geometry for passive chips, dual-row and quad-row ICs,
SOT-style packages, pin headers, pushbuttons, testpoints, and TO-style
through-hole packages. Testpoints and radial capacitors use round fallback
bodies in both runtime rendering and assembly export.

Bodies that a board file describes itself stand in `staticBodyPlacements`: extruded
polygons, cylinders, cones, and spheres. The runtime, the assembly export, and stitched
parts of model archives build them from `geometry`, `positionMil`, `mountSide`, and
`rotationDeg`. A part with such a body gets no fallback body.

Embedded STEP models can use:

```js
{
    origin: 'embedded',
    name: 'embedded.step',
    format: 'step',
    payloadText: 'ISO-10303-21;'
}
```

For imported STEP assemblies, the runtime compares the fully assembled mesh
envelope with an authored model-bounds projection before applying a separate
quarter-turn around the model X axis. When the imported assembly has already
exchanged its depth and height axes, the duplicate tilt is omitted. Toolkits
can set `modelTransform.preserveSourceAnchor: true` when an authored body origin
must remain fixed without requesting component-center recovery.

## Detail Primitives

The runtime expects pre-normalized primitive lists for:

- pads and vias with drill and copper dimensions;
- tracks and arcs with layer metadata;
- fills and polygons with point loops or B-Rep ring metadata;
- silkscreen tracks, arcs, fills, and texts;
- optional solder-paste fills in `detail.paste`;
- copper text primitives.

The viewer does not infer source-file semantics. When a scene needs
format-specific layer mapping, solder-mask interpretation, text layout, or
model matching, the source toolkit should encode those decisions in the scene
description.

Stroke text with `rotationFrame: 'board'` applies its clockwise `rotation`
around the insertion point after mirroring the glyphs in local X. The default
glyph-relative rotation follows the handedness of the text. A left-aligned
single line may provide `strokeSpanMil`, the distance between its outer stroke
centerlines, with the first centerline at the insertion X coordinate.

Texts in an outline font (`fontType` 1) are drawn with their font as flat pictures, on
silkscreen and on copper. `hAlign` (`left`, `center`, `right`) and `vAlign` (`center`,
`top`, anything else for the first baseline) say how they lie around `x` and `y`. Copper
texts below the solder mask have the color of covered copper.

An outline text with `isInverted` is a filled area with the letters cut out of it. The
scene states both in `invertedArea`, because every format has its own rules for them:

```js
{
    x: 0, y: -200, width: 400, height: 200, // Upper left corner and size
    fontSize: 100,
    lines: [{ text: 'A1', x: 118, y: -65, width: 164 }]
}
```

All lengths are in mils. The places count from `x` and `y` of the text, to the right and
down, before it is mirrored and turned. In a line, `x` is the left edge of what is visible
of the letters, `width` its width, and `y` the baseline. The letters are stretched to this
width, so they fit even if the browser lacks their font. An area without a finite number
in every field, or without `lines`, is not used.

Without `invertedArea`, the viewer measures the letters. The area then reaches
`marginBorderWidth` around them. With `useInvertedRectangle`, it has the size
`textboxRectWidth` by `textboxRectHeight`, and its lower left corner is the place of the
text. `textboxRectJustification` says at which of nine points it holds the letters, by
columns from the upper left (1) to the lower right (9), and `textOffsetMil` how far they
stay away from the edges that they are aligned to.

`sizeX` is the width of stroke letters and `sizeY` their height.

Assembly exports write texts with the same strokes as the 3D view. Every connected shape
of a text is a body of its own, named `silkscreen-top-text-1` or
`silkscreen-top-text-1-island-2`. Texts in an outline font are written in the stroke font
at the size of their own, because their shapes are not available. Inverted ones are the
filled area of the view, and their letters keep to the room that they have there.
`PcbAssemblyBoardArtwork.apply()` leaves the bodies of texts out on a side that gets a
picture, since the picture shows them.

Fills of the silkscreen state their outline in `points` and their openings in `holes`. In
the view, an edge of 0.75 mil around every outline closes gaps between neighbors. A fill
with `isStroke: true` is a piece of a line or an arc that the source has cut. It has no
such edge, so it is as wide as its outline says.

Tracks, arcs, fills, polygons, and copper texts state their layer as `layerId`, or as
a name in `layer`, `layerName`, or `side`: 1 is the top, 32 the bottom. Copper on
inner layers is drawn neither in the 3D view nor in exported boards, since the board
is one solid body. The layer of a pad without a hole decides in the same way which
faces it has copper on. Pads with a hole, on the multi-layer 74, or without a layer
have it on every face they state a size for.

Tracks and arcs can name the holes in them as `holes`, a list of closed rings of points like the
openings of a polygon. Such a stroke is the copper around a drill, for example a pad that a Gerber
file draws with a round pen. The view and exported boards open it at each of these holes. A hole can
lie in the middle of the stroke, at its edge, or across it. Without `holes`, bare strokes stay
whole in the view. Below the solder mask and in exported boards, every stroke is open at all drills
of the board.

Pad `rotation` turns from `x` towards `y` in board axes, on the bottom as on the top.
Scenes must not reverse it for the bottom, as altium-toolkit did before 1.4.74. The
CircuitJSON adapter brings the angles of all rows into this sense: rows of KiCad
boards count `y` down and angles counter-clockwise, and the angles in parts on the
bottom the other way.

Through-hole pads can describe offset or slotted drills with `holeOffsetX`,
`holeOffsetY`, `holeSlotLength`, and board-space `holeRotation`; pad `rotation`
is not added to the drill angle. Board substrate export uses
`detail.drillQuality` values of `low`, `medium`, or `high` to choose circular
drill sampling density. Direct CircuitJSON polygon-plated holes are normalized
through the shared hole primitive model: polygon extents become the pad's local
copper size and pill width/height become `holeDiameter` and `holeSlotLength`.
`holeOffsetX` and `holeOffsetY` lie in board axes and count for the board, the
copper, the plated wall, and exported boards alike.

The wall of a slot is copper when a copper size of its pad is larger than the slot. A slot
can also lie in other copper, such as an area. Its pad then has no sizes and states
`barrelOnly: true`, as a via does that is only the barrel of a round hole.

The holes of a board are those of its pads and vias and `board.cutouts`. Cutouts of
the silkscreen, such as `silkscreen.top.drillCutouts`, open nothing but the
silkscreen. Holes and `board.cutouts` may overlap each other and reach over the edge
of the board. A toolkit states a milled curve as a row of short slots, each of them a pad
of its own. The viewer opens the exact area that they cover together. When they cut
the board, all pieces stay in their place, also those inside of a closed way. In exported
boards, no copper, silkscreen, solder paste, or text covers a hole or a cutout.

Pads whose copper is neither a circle nor a rectangle carry `outlineRegions`: a
list of regions, each a list of loops of `[x, y]` points in mils. The first loop
of a region is its edge, the others are areas without copper. The points count
from the pad's `x` and `y`, before its `rotation`, and hold for every face the
pad reaches; the copper sizes state the box around them. Equal pads can refer to the
same list, which makes a scene smaller and faster to draw.

`board.contours` contains every independently extruded board or panel outline.
The top-level board bounds center all detail, while runtime bodies, outlines,
solder-mask faces, and exported substrate meshes iterate the contour list. An export
names a single body `board`, several ones `board-1`, `board-2`, and so on.

Rounded SMT pads set `hasRoundedRect`, the side-specific
`roundedRectShapeTop`/`roundedRectShapeBottom`, and
`cornerRadiusTop`/`cornerRadiusBottom` as a percent of the shortest copper side.
Exported boards have the same corners as the 3D view.

Copper that lies beside its pad states the distance per face as `offsetTopX`,
`offsetTopY`, `offsetBottomX`, and `offsetBottomY`, in the axes of the unturned
pad. The drill stays at the pad's `x` and `y`.

Route-derived vias use the same `detail.vias` shape as standalone vias, and
surface route segments use `layerId: 1` for top copper or `layerId: 32` for
bottom copper.

Via surfaces can set `isTentingTop` and `isTentingBottom` independently. A
truthy field adds a solder-mask ring on that board surface while the plated
through-hole barrel remains copper. A mixed via therefore renders one covered
annulus and one exposed annulus; a via with both fields explicitly false stays
on the exposed-copper path. The source toolkit owns this classification.

`detail.maskOpenings` holds what a board or a footprint draws into its solder
mask beside the openings of its pads and vias. Each entry is a shape of one face:

```js
{
    side: 'top', // or 'bottom'
    points: [{ x, y }], // like all places of the detail
    isFilled: true, // the area within the points is open
    width: 0, // a line of this width along the points is open as well
    holes: [[{ x, y }]] // optional places that stay covered
}
```

An outline with a width states its first point again at its end. The mask of the
3D view and of exported assemblies is open there, and copper in such a place is
bare. A covered via becomes bare where the openings hold all of its copper; its
tenting only says that the via itself opens no mask. Entries must not change
after the first use. CircuitJSON boards state these shapes as notes on `F.Mask`
and `B.Mask`, and `PcbScene3dCircuitJsonAdapter` reads them from there.

`detail.maskTexts` holds the texts on the solder mask layers, with the fields of
`detail.copperTexts` and a `side` of `top` or `bottom`. The viewer turns their
letters into openings. A text can state their shapes as `letterOutlines`, a list
of shapes that are each an outer ring and its holes, all with places of the
detail. CircuitJSON rows of kicad-toolkit state them as `letter_outlines`, since
KiCad stores the letters of outline fonts. Without them the letters have the
shapes of exported texts, so those of outline fonts are written in the stroke
font at the size of their own.

A text in an outline font often stands on the copper below as well, with the same
place, size, and font. Then the copper text is bare as a whole, in its own font.

Filled `contours` may contain point loops or line/arc segment loops. Segment
records are recognized by their type or start endpoint before point conversion;
arc `x`/`y` fields describe centers, not vertices. Arc segments can provide an
explicit signed `sweepAngle` to preserve direction and sweeps across zero.

For an external model with `preserveSourceOrigin: true`, the geometry retains
its native coordinates through loading and placement. The viewer applies the
authored rotation and signed offset about that origin, including pin geometry
below the mounting face. A placement may supply `sourceFrameScale` to map
its local axes into the board coordinate system.
