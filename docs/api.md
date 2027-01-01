# API

The package exports all public APIs from `pcb-scene3d-viewer` and
`pcb-scene3d-viewer/scene3d`.

## Rendering Shell

### `PcbScene3dShellRenderer.render(documentModel, translate?)`

Returns HTML markup for the optional interactive 3D scene shell.
`documentModel` accepts a legacy scene/parser model, a dense CircuitJSON array,
an `ecad-toolkit.document.v1` result, or a prepared
`CircuitJsonDocumentContext`. CircuitJSON shapes use the shared context index to
derive board, component, and BOM summary counts.

The markup includes:

- `[data-scene-3d-viewport]` canvas mount;
- `[data-scene-3d-loading]` loading overlay;
- `[data-scene-3d-preset]` camera preset buttons;
- `[data-scene-3d-toggle]` visibility toggles;
- `[data-scene-3d-export="models-zip"]` model export action.
- `[data-scene-3d-adjustment]` transform inputs rendered after a component is
  selected.

`translate` is an optional `(key) => string` function. Built-in English
fallbacks are used when no translator is provided.

Elements with a translated text name their message keys in the attribute
`data-scene-3d-i18n`, one `target:key` pair per text. The target is `text` or the
name of an attribute. Hosts that add elements of their own to the shell can bind
them the same way:

```js
'<button title="' +
    translate('host.hint') +
    '"' +
    PcbScene3dTextBinding.attribute({ title: 'host.hint' }) +
    '>'
```

## Controller

### `new PcbScene3dController(viewportNode, documentModel, options?)`

Wires the optional DOM shell to a `PcbScene3dRuntime`.

Important options:

- `sceneDescription`: already-prepared scene description.
- `boardColors` customizes generated materials for one view. Supply any of
  `surfaceColor`, `edgeColor`, `coveredTrackColor` (straight and curved tracks)
  and `coveredFillColor` (zones) as packed sRGB integers from 0 to 0xffffff.
  Omitted colors follow the usual board and mask rules. The controller keeps
  the original scene for export and leaves component materials unchanged.
- `scenePrepClient`: object with `prepareScene(documentModel, sessionAssets)`.
- `buildScene`: function that returns a scene description.
- `createModelRegistry`: optional function passed into `buildScene`.
- `createRuntime`: optional runtime factory for tests or custom hosts.
- `sessionAssets`: companion model assets passed to scene preparation.
- `modelLoaderOptions`: optional runtime model-loading policy. It accepts the
  same `fetch`, `allowNetworkModelFetch`, `authHeaders`, `authHeadersForUrl`,
  `fetchTimeoutMs`, `modelCache`, `maxModelBytes`, `maxModelResources`, and
  `maxModelTotalBytes` fields as `PcbAssemblyModelMeshLoader`. The policy is
  also forwarded unchanged to model ZIP export.
- `setLoadingVisible`: callback for shell loading state.
- `onComponentSelectionChange`: callback for 3D picks.
- `translate`: optional `(key) => string` translation function.

Preparation precedence is explicit: `sceneDescription`, then
`scenePrepClient`, then direct canonical CircuitJSON adaptation, and finally
the legacy `buildScene` callback. If asynchronous scene preparation fails, a
canonical document still falls back to direct adaptation with the supplied
adapter and asset options.

Methods:

- `getDocumentModel()`: returns the mounted document model.
- `setSelectedNet(netName)` highlights the named net beneath visible components.
  Pass the original board name, including any sheet path. During startup the
  latest selection wins. An empty string clears the highlight.
- `setSelectedComponent(componentKey, options?)`: highlights and inspects a
  component. With `{ center: true }` a component that was not selected yet also
  moves to the middle of the view, at the same direction and zoom. Passing the
  current selection again, or a pick reported by `onComponentSelectionChange`,
  does not move the view. The key is the designator, or the `componentKey` of the
  scene entry where several components share a designator.
- `refreshTexts()`: writes all texts of the view again. Call it after the
  language behind `translate` has changed. The scene, camera, toggles, and
  selection stay as they are.
- `dispose()`: releases event listeners, worker clients, and runtime resources.

When a component is selected, the controller renders live scale, rotation, and
offset controls in the inspector. Edits are kept in memory for the mounted
controller only and are forwarded to the runtime through
`setComponentAdjustment()`.

The eye beside the inspector title controls the entire component. When two
or more external models have loaded on that component, each file also has
its own eye. Repeated files have numbered rows. The
`data-scene-3d-model-visibility` attribute holds the zero-based model index
within the selected component. A host that supplies a runtime can call
`hooks.onSelectedModelsChanged()` as models finish loading to refresh an
already open inspector.

The optional `onProgress(row)` callback reports how far the view has loaded.

- `overall` is the finished share of the loading time, from 0 to 1. It never
  decreases, so a host can show it directly in a progress bar. The viewer
  estimates the time of each part from the lines, pads and drills of the board
  and from the size and format of its models. The number of records alone says
  little: one large model can take longer than all other parts together.
- `stage` names the operation. Measured operations add `completed` and `total`,
  the records that are done and all of them.
- `model` is the file name of the STEP model that is being read. Only the
  `models` stage has it, and only while a model takes a while.
- `background: true` marks an operation that the view does not wait for yet.
  Models load beside everything else, and a worker builds the copper while the
  artwork loads. Such a row counts for `overall`, but does not name the current
  step.

The picture keeps up with these rows: every component appears as soon as its
model is loaded. The view draws at most once per frame for that.

The first rows, `bodies` and `placements`, belong to the preparation of the
scene. They have no `overall`, because the parts of the view are not known yet.
The `complete` row is the last one.

## CircuitJSON Input

### `PcbScene3dBoardMaterialPalette`

The `pcb-scene3d-viewer/scene3d` subpath exports the shared board-material
resolver used by both runtime meshes and assembly export.

- `resolveSurfaceColor(board, options?)` returns the authored or fallback
  solder-mask face color.
- `resolveBoardSurfaceColor(board, options?)` returns the display-darkened
  solder-mask face color.
- `resolveEdgeColor(board)` returns an authored `edgeColor` or the light FR-4
  substrate fallback `0xc9ca78`.
- `isGeneratedSurfaceVisible(options?)` and
  `isGeneratedBodyVisible(options?)` expose the generated-board visibility
  decision.

Runtime and exported board edges call the same resolver, so a missing edge
color cannot produce different substrate materials in the two paths.

### `PcbScene3dCircuitJsonAdapter`

Converts a common CircuitJSON `DocumentResult`, prepared
`CircuitJsonDocumentContext`, or serialized element array into the normalized
scene description consumed by the runtime.

Methods:

- `isCircuitJsonModel(value)`: returns true for accepted document, context, or
  structurally valid array inputs without freezing or mutating an unprepared
  caller value. Shared normalization and schema validation occur in `prepare`.
- `isDirectCircuitJsonModel(value)`: returns true when the canonical input
  should bypass host `buildScene` callbacks.
- `prepare(circuitJson)`: returns a `CircuitJsonDocumentContext`, normalizes
  supported legacy rows through the shared CircuitJSON boundary, reuses a
  canonical document validation proof, and prepares the `elements` index once.
- `build(circuitJson, options?)`: returns a runtime-ready scene description and
  reuses an existing context `elements` index when supplied. Canonical
  `cad_component.model_asset` records are consumed directly and matched against
  canonical document assets or `options.sessionAssets` through a prebuilt
  descriptor-safe alias index. The index is not built for documents without
  model references, is cached in a supplied context for repeated builds, and
  materializes a canonical payload only when its first model reference is used.
  Plated-hole copper and drill geometry comes from the shared
  `CircuitJsonPcbHolePrimitiveModel`, so polygon pad outlines and pill slots use
  the same canonical shape and dimensions as the producing toolkit. Drill
  rotation is board-space and is never added to pad rotation a second time.
  Rectangular and square apertures retain width, height, and rotation rather
  than being approximated as circles or pill slots, including assembly export.
  Every selected panel contour, or every board contour when no panel exists,
  is retained in `board.contours` and rendered/exported independently.
  `options.modelUrlResolver` can attach caller-owned URL resolution metadata to
  `cad_component` external models without fetching them. `projectBaseUrl`
  resolves relative model URLs and package-style `node_modules/...` model paths,
  `drawFauxBoard: true` generates a board around component bounds when no board
  or panel exists, `boardDrillQuality` controls generated circular
  drill/cutout sampling, and `showPcbNotes: true` renders note, fabrication,
  and courtyard artwork as silkscreen detail. `showPcbPaste: true` renders
  direct solder-paste artwork as a separate top/bottom overlay.

- `sceneRows(model, options?)`: selects the rows of a serialized element array that `build` reads
  with these options. Ports, nets, inner copper areas, and, without `showPcbNotes`, most notes are
  left out. They are often the larger part of a model, so an app that builds scenes in a worker
  sends less. The rows are not copied.

For canonical document and prepared-context inputs, the returned scene's
`sourceFormat` is the exact canonical `source.format`. Dense element arrays,
which do not carry source metadata, retain the `circuitjson` fallback. Routed
traces and copper pours default to covered when their coverage property is
omitted; an explicit `covered_with_solder_mask: false` remains an exposed
opening. Standard vias default to tented and honor `is_tented: false` as an
explicit opening.

`PcbScene3dController` and `PcbScene3dRuntime` call this adapter automatically
when they receive direct CircuitJSON input. See
[CircuitJSON usage](circuitjson.md) for supported elements, units, and examples.

### `CircuitJsonCadModelAssetResolver`

`withModelAssetUrls(document)` accepts an element array, common
`DocumentResult`, or prepared context. It returns the same input shape when no
derived URL is needed; otherwise it returns a new array, canonical document
envelope, or prepared context with `model_asset` paths promoted to explicit
CircuitJSON model URL fields. Source metadata, extensions, assets, diagnostics,
and statistics are preserved. This utility remains available for consumers
that need explicit URL fields; the viewer adapter does not require it.

`withSessionAssetResolver(options, documentAssets?)` retains its public session
asset behavior and also accepts canonical document assets. Alias lookup is
indexed once and does not invoke asset accessors. Exact case-sensitive project
paths take precedence. Case-insensitive lookup is a compatibility fallback only
when one unique asset owns the folded path; ambiguous folded paths do not
resolve. Resolved metadata is copied through a descriptor-safe boundary.

`withContextAssetResolver(options, context)` uses the same behavior while
caching the canonical document-asset alias index in the supplied prepared
context. Session assets remain request-specific and take precedence over
document assets. Referenced GLTF `buffers[].uri`, OBJ `mtllib`, and WRL
`ImageTexture` companions are attached as `externalBuffers` or `resources`
when their safe project-relative path matches an indexed asset. Parent
traversal, absolute paths, and URL schemes are never attached implicitly.

### `CircuitJsonLeftoverModelRows`

`find(rows, findModel)` returns the `Set` of `cad_component` rows that remained from an
earlier version of a footprint because another row of the same part replaces them. The
adapter never draws them. Hosts that export single parts can leave out the same rows:

```js
const { modelRowMatcher } =
    CircuitJsonCadModelAssetResolver.withSessionAssetResolver(
        { sessionAssets },
        documentAssets
    )
const leftovers = CircuitJsonLeftoverModelRows.find(rows, modelRowMatcher)
```

See [model formats](model-format.md) for the rules.

### `PcbScene3dModelMaterialFiles`

`attach(sceneDescription, sessionAssets)` returns the scene with the `.mtl` files of
the session as `relatedFiles` of its OBJ models: of components, external placements,
and the board assembly model. Hosts call it after they built or prepared a scene, since
scene builders do not know the files. The model picks its own files when it is read.

`forStatement(model, statement)` returns the attached files that one `mtllib` statement
names, and `find(model, reference)` one of them or `null`. See
[model formats](model-format.md) for the rules.

## Runtime

Pass `fitToView: true` to the controller or runtime to fit visible geometry
after loading and on resize. Manual navigation takes priority. Call
`runtime.setPreset(preset, { fit: true })` to reset the framing, or
`runtime.zoomBy(factor)` for a manual zoom.

`runtime.setToggles({ solder: false, 'static-bodies': true })` applies
visibility together. The solder setting also covers models that finish
loading later. `PcbScene3dSelectionMarkerFactory.indexPads(scene)` returns
a map keyed by component. Pass its pad list and `boardSurface: true` in
the marker options to draw a footprint on a bare board.

For components with several loaded models, the inspector shows an eye
button for each placement. `runtime.getComponentModels(componentKey)`
returns an array of `{ index, name, hidden }` entries for the current view.
Use `runtime.setModelHidden(componentKey, index, hidden)` to change one
entry. Indices follow the order in which the models finish loading. Two
placements may use the same file. Query the indices again after loading a
new scene. A component or group switch can hide a model without changing
its own switch. The source document and exported files stay unchanged.

For editable board colors, pass `separateCoveredCopper: true` in the
palette of `PcbScene3dBoardMaterialPalette.forView(scene, colors)`. Optional
`bottomCoveredTrackColor` and `bottomCoveredFillColor` override the top colors.
Call `PcbScene3dBoardMaterialPalette.paint(root, colors)` to change the
generated board materials after loading.

### `PcbScene3dVisibilityGraph`

Applies render-group visibility and per-component visibility as two ordered
self-adjusting computations. `apply(state, changedPaths)` starts at readers of
the supplied toggle or revision roots, reuses unaffected effects, and returns
the stage result map with each stage's `recomputed` flag. A null change set is
conservative and repairs both stages. `clear()` reclaims stored traces.

The public root and `/scene3d` entrypoint also re-export the canonical
`SelfAdjustingComputation` identity from `circuitjson-toolkit`.

### `new PcbScene3dRuntime(viewportNode, sceneDescription, hooks?)`

Creates the Three.js scene in a browser viewport.

The persistent runtime routes toggle, selection, hidden-component, and model
topology changes through `PcbScene3dVisibilityGraph`. Changes within mutable
maps and sets use explicit structural revision roots so identity-stable
containers cannot cause stale visibility reuse.

Hooks:

- `setDiagnostics(messages)`: receives user-facing diagnostics.
- `setSelection(selection)`: receives component picks, or `null` for a click
  beside components. Hidden components and components behind the board are not
  picked. While a click would hit a component, the canvas carries the class
  `is-over-component`; the shipped styles show the pointing hand for it.
- `loadRuntimeModules()`: optional async loader returning `{ THREE,
OrbitControls }`.
- `translate`: optional translation function for interaction hints.
- `modelLoaderOptions`: opt-in model URL fetch policy and cache settings.

The live runtime accepts STEP/STP, WRL/VRML, STL, OBJ, GLTF/GLB, and 3MF
placements. Text-capable formats accept `payloadText`, `text`, and string
`data`; every format accepts binary `data`, `bytes`, `payloadBytes`, or browser
`File`/`Blob` content. URL fetching remains opt-in through an injected `fetch`
function or `allowNetworkModelFetch: true`. Relative GLTF sidecars resolve
beside absolute or project-relative main model paths. WRL texture references
are replaced with local or explicitly fetched data URIs before Three.js parses
the model, preventing implicit texture networking. STL, OBJ, GLTF, and GLB use
the shared faceted mesh pipeline so runtime and assembly export preserve the
same units, material color, opacity, and vertex-color behavior. 3MF files are drawn
by Three.js in the runtime and read by the viewer's own reader for the assembly
export, both in the unit that the file states.

STEP models are read by the installed `trislate` package. The viewer starts its
module worker `/node_modules/trislate/src/browser/import-worker.mjs`, which is
persistent and serialized per loader. When Web Workers are unavailable, the
viewer imports `/node_modules/trislate/src/index.mjs` instead. Both are the plain
modules of the package: serve its `src/` directory as it is. Worker transfer uses
a loader-owned byte snapshot, and a rejected module import is evicted so callers
retain their input and can retry transient failures.
A failed import comes back from the worker as a result with its error message;
the loader rejects the affected request with the reported cause and can retry
the next load without an uncaught worker exception.

Static `authHeaders` are sent only to the main model origin. A host that
intentionally authorizes another origin can return headers from
`authHeadersForUrl(url, { mainUrl, sameOrigin, label })`. Each fetch scope
defaults to 128 MiB per resource, 256 resources, and 512 MiB aggregate; override
these with `maxModelBytes`, `maxModelResources`, and `maxModelTotalBytes`.

### `PcbModelArchiveExporter.buildArchive(options?)`

Exports resolved STEP/STP, WRL/VRML, 3MF, GLB/GLTF, STL, and OBJ sources. Raw
models accept the same canonical text, byte, file, and explicitly enabled URL
sources as the runtime. `modelLoaderOptions` is shared with stitched-component
mesh loading and raw URL export. Exact canonical project paths, source streams,
or IDs define deduplication; same-basename models in different paths remain
distinct. A controller derives the archive base name from `summary.title`,
canonical `source.fileName`, or the legacy `fileName`, in that order.
Each raw source is written to a unique pattern directory under its original
source basename. Safe relative GLTF buffers/images, OBJ resources, and WRL
textures are written beside it so internal references remain valid. Every raw
`exportedEntries` row includes `bundleDirectory` and `companionPaths`.

Methods:

- `setPreset(preset)`: applies `top`, `bottom`, or `isometric`. `top` and `bottom`
  keep the zoom and the place of the board in the middle of the view; `isometric`
  shows the whole board.
- `setToggle(toggleName, enabled)`: updates `external-models`,
  `fallback-bodies`, or `copper`.
- `setSelectedDesignator(designator)`: updates highlighted component. Pass the
  `componentKey` for a component that shares its designator.
- `setSelectedNet(netName)` marks the matching copper on both faces without
  changing the camera. It matches `selectionNetName` or `netName` on detail
  primitives. Hiding copper hides the highlight. Clearing the selection
  releases its geometry and worker.
- `getComponentSourceType(designator)`: tells as what the component is drawn:
  `external-model` for a loaded model, `static-body` for a body of the board file,
  `component` for a simple body, and an empty text without any of them.
- `centerSelectedComponent()`: moves the highlighted component to the middle of
  the view, at the same direction and zoom.
- `setComponentAdjustment(designator, adjustment)`: applies a live,
  model-local transform adjustment to the component with this key. `adjustment` uses `{ scale, rotationDeg,
offsetMil }` with X/Y/Z objects in scene units.
- `whenReady()`: resolves after initial runtime setup.
- `dispose()`: releases renderer, controls, listeners, and DOM nodes.

## Worker Client

### `new PcbScene3dWorkerClient(workerFactory)`

Wraps a host-created scene-preparation worker.

Methods:

- `prepareScene(documentModel, sessionAssets?)`: posts a
  `scene3d:prepare` request and resolves the returned scene description.
- `dispose()`: terminates the worker and rejects pending requests.

The worker starts with the client, so a host can create the client before the
view opens. A worker that fails while no request waits is replaced at the next
request.

The worker protocol is intentionally small:

```js
worker.postMessage({
    type: 'scene3d:prepare',
    requestId,
    documentModel,
    sessionAssets
})
```

Workers respond with `scene3d:success` and `sceneDescription`, or
`scene3d:error` and `message`.

## Loading Ahead

### `PcbScene3dPreloader.preload()`

Loads the Three.js modules and starts the
[worker that builds the board](generated-geometry-workers.md) before a view
opens, so that the first picture does not wait for them. The next
`PcbScene3dRuntime` uses both. Call it when a user is likely to open the view,
for example while the page is idle. It resolves when the modules are there and
rejects when they cannot be loaded; the view then tries again by itself.

A `PcbScene3dController` with a `scenePrepClient` calls it as soon as it starts
to prepare the scene, unless it has an own `createRuntime`.

## Assembly Geometry Export

`PcbAssemblyGeometryBuilder.build(scene, { includeComponents: false })`
omits imported models, fallback packages and static bodies. Supply the same
option to the progress tracker. `PcbAssemblyGeometryBuilder.componentResolver(scene)`
returns a function from an assembly mesh to its owning component.
`PcbAssemblyStepWriter.write({ name, meshes, producer })` accepts a host name
for the STEP header.

The builder accepts the same packed sRGB `boardColors` palette as the
viewer. Without `boardColors.surfaceColor`, every board body has the
`surfaceColor` of its own contour, or the default green. Copper under the
solder mask has the tint that the 3D view gives it on a mask of this color,
unless `boardColors` states a color for the tracks or pours of its face.
Copper lettering and tented vias use the track color. Bare pads and vias and
all copper in openings of the mask keep their metal finish; the pieces of
tracks and pours there are bodies named `copper-<side>-bare-<number>`. Scenes
that say nothing on their mask show all copper as metal.
`PcbScene3dMaskCoveredCopperMaterial.resolveColor(mask)` returns the tint for
a packed mask color. Set `separateBoardEdges: true` for a display export
with a separate edge color. Keep it off for a closed CAD substrate.

### `PcbAssemblyGeometryBuilder.build(sceneDescription, options?)`

For display exports such as GLB, set `options.separateCopperSurfaces` to
`true` to prevent copper faces from flickering at the same depth. On each
board side, the outer faces of tracks, arcs and copper lettering rise by
0.25 mil above the pours and pads rise by 0.5 mil. Via plating moves up to
0.25 mil towards the drill axis. Leave the option off (the default) for
measured exports such as STEP.

Builds export meshes from a prepared scene description. `options.modelMeshLoader`
can provide external model meshes, `options.includeModels: false` skips external
model loading, and `options.renderFallbackBodies: false` disables procedural
component bodies for unresolved models. Placements with `renderAsBoundingBox:
true` are exported as procedural component bodies instead of loading the
referenced model. Optional solder-paste detail exports as distinct paste meshes
when present in `sceneDescription.detail.paste`. `options.progress` accepts a
`PcbAssemblyGeometryBuildProgress` or any object with the same `advance` and
`finish` methods.

### `PcbAssemblyGeometryBuildProgress.create(sceneDescription, onProgress, options?)`

Creates a progress tracker sized to the prepared scene. Pass it to
`PcbAssemblyGeometryBuilder.build()` as `options.progress`. `options.startValue`
and `options.endValue` (defaults `10` and `75`) set the percentage range.
`onProgress(event)` is called only when the integer `value` changes, so a stage
with few items can pass without an event. Each event has these fields:

- `value`: integer percentage within the configured range.
- `message`: English status text, for example `Building copper tracks 3/120`.
- `stage`: machine-readable id of the build step.
- `completed`: 1-based index of the item just built.
- `total`: number of items in the list that item belongs to.

`stage`, `completed`, and `total` are present only when the build step supplies
them; events never contain keys with `undefined` values. `completed` and `total`
are the numbers shown in `message`, so hosts can translate the progress text
from these fields and fall back to `message` for a stage they do not know.

| `stage`             | Counted list                                  | `message`                        |
| ------------------- | --------------------------------------------- | -------------------------------- |
| `board`             | none                                          | `Building board substrate`       |
| `copper-tracks`     | copper tracks                                 | `Building copper tracks n/N`     |
| `copper-arcs`       | copper arcs                                   | `Building copper arcs n/N`       |
| `copper-fills`      | copper fills and copper polygons, as one list | `Building copper fills n/N`      |
| `pads`              | pads; each pad reports its top and bottom     | `Building pads n/N`              |
| `vias`              | vias                                          | `Building vias n/N`              |
| `copper-texts`      | copper text                                   | `Building copper labels n/N`     |
| `silkscreen-tracks` | silkscreen tracks of one side                 | `Building silkscreen tracks n/N` |
| `silkscreen-arcs`   | silkscreen arcs of one side                   | `Building silkscreen arcs n/N`   |
| `silkscreen-fills`  | silkscreen fills of one side                  | `Building silkscreen fills n/N`  |
| `silkscreen-texts`  | silkscreen text of one side                   | `Building silkscreen labels n/N` |
| `paste`             | solder-paste fills of one side                | `Building solder paste n/N`      |
| `models`            | external component models                     | `Loading component models n/N`   |
| `complete`          | none                                          | `Geometry meshes ready`          |

Stages run in table order and lists without items report nothing. The four
silkscreen stages run for the top side and then for the bottom side; `paste`
does the same. Their counts restart at 1 for the bottom side. `models` is
reported only when `options.modelMeshLoader` is supplied and
`options.includeModels` is not `false`. Tracks count one by one, although those
whose ends meet become one body.

Hosts can also drive a tracker directly with `advance(units, message, detail?)`
and `finish(message, detail?)`. The optional `detail` object takes `stage`,
`completed`, and `total`: `stage` is forwarded when it is a non-empty string,
`completed` and `total` when they are finite numbers.

### `PcbAssemblyGltfWriter.write(options?)`

Writes faceted assembly meshes as GLTF 2.0 JSON or binary GLB.

Options:

- `name`: scene name.
- `meshes`: export meshes with `vertices`, `faces`, optional linear RGB or RGBA
  `color`, optional `opacity`, and optional board `texture`: `top` and `bottom`
  as PNG or JPEG data URIs, and the `bounds` (`minX`, `minY`, `maxX`, `maxY` in
  mesh coordinates) that both pictures cover. Without `bounds` they cover the
  bounds of the mesh. A mesh with its own `picture` shows that one instead: `uri` as
  PNG or JPEG data URI, `coordinates` with `[u, v]` for every vertex, counted from the
  upper left corner of the picture, and optional `wrapS` and `wrapT` (`clamp`,
  `mirror`, or `repeat`) and `isPixelated` for sharp pixels.
- `format`: `gltf` or `glb`.
- `binary`: optional boolean equivalent to `format: 'glb'`.
- `includeSceneMetadata`: when `true`, emits a default camera and punctual light
  for third-party GLTF viewers.

Meshes of equal shape and look, such as the pads of a board, are written once. Every mesh has a
node with its own name. The first one of a shape contains its place in the coordinates of its
corners, the others refer to it with a `translation`. Corners may differ by 0.001 mil. A mesh with
a board `texture` only shares its corners with one at the same place.

Triangles share corners that have the same place, direction, color, and place in a picture. Flat
faces therefore still have sharp edges. The indexes of a mesh take two bytes each up to 65,535
corners, and four beyond that.

Meshes count in mils. The files count in meters with `y` up, as glTF defines it.
Returns a GLTF JSON object for `gltf` and a `Uint8Array` for `glb`. RGBA colors
or opacity values below `1` are emitted as blended GLTF materials. Mesh
`vertexColors` are exported as `COLOR_0`, and mesh `material` metadata is
preserved in material extras.

glTF knows PNG and JPEG pictures only. The writer leaves out any other picture,
such as SVG, because other programs could not load it, and that face keeps the color
of the mesh. `PcbAssemblyGltfValidator` reports such pictures of other files as
`gltf_image_type_invalid`. Faces with a picture have a white base color, so the
picture keeps its own colors.

### `PcbAssemblyColor`

`color` and `vertexColors` of assembly meshes hold linear sRGB values from 0 to 1, as
glTF, Three.js, and the STEP importer count them. All writers take them.

- `fromDisplay(color)` converts a display color, such as `[0x22 / 255, 0x66 / 255, 1]`,
  to a mesh color. A fourth value is an opacity and stays as it is.
- `toDisplay(color)` converts a mesh color to a display color.
- `baseColorOf(mesh)` returns the color of a mesh, white for a mesh with vertex colors
  alone, and a light gray for a mesh without any color.
- `vertexColorsOf(mesh)` returns the vertex colors when they belong to its vertices.
- `displayColorOf(mesh)` returns the one display color that STEP and WRL files hold.
  Different vertex colors give their mean.

### `PcbAssemblyPolygonTriangulator`

Faces of assembly meshes may have any number of corners and notches. The GLTF writer and
STEP files with triangles split them into triangles, and WRL files hold convex faces. STEP
solids hold flat faces as a whole, with inner edges at the holes. STEP files consist of
solids up to 512 meshes, 5,000 flat faces, and 20,000 vertices, and of triangles beyond that.

- `triangulateFace(indexes, vertices)` returns triangles that cover the face and nothing
  beside it, in its winding. Points on a straight edge stay corners, so that neighboring
  faces share all edges.
- `convexFaces(indexes, vertices)` returns a convex face as it is and splits any other one.
- `normal(points)` returns the unit normal of a polygon, wherever its first corner lies.

### `PcbAssemblyBoardArtwork.apply(meshes, sceneDescription, pictures)`

Attaches `pictures.top` and `pictures.bottom` to all board meshes that
`PcbAssemblyGeometryBuilder.build()` made from the scene. Returns new mesh rows.

`PcbAssemblyBoardArtwork.area(sceneDescription)` tells the area that both pictures
have to cover, in mils and in the axes of the scene: `minX`, `minY`, `maxX`,
`maxY`, `widthMil`, `heightMil`, and `yAxis`. It returns `null` for a scene without
a board size. Both pictures are drawn as seen from the top, with the north of the
board at their upper edge. The one of the bottom is seen through the board, so its
texts are drawn mirrored and read the right way round on the exported board.

### `new PcbAssemblyModelMeshLoader(options?)`

Loads STEP, WRL, STL, OBJ, GLTF, and GLB external models into assembly meshes.
WRL models are read with their `Transform`, `Switch`, and `LOD` nodes.
By default the loader only reads embedded payloads, session files, and provided
byte buffers. Network loading is opt-in through either an injected `fetch`
function or `allowNetworkModelFetch: true`. Remote `.gltf` buffer sidecars are
resolved relative to the `.gltf` URL and use the same fetch, auth-header,
timeout, and cache policy as the top-level model.

Options:

- `stepLoader`: custom STEP loader. The default one reads every content once, so one
  loader may serve several boards, also when their models share a name or path. The
  content of a model must not change as long as its loader is used. `dispose()`
  releases the worker and all models that were read.
- `fetch`: host-provided fetch function for resolved model URLs.
- `allowNetworkModelFetch`: use `globalThis.fetch` for `resolvedUrl` or
  `sourceUrl` models when no local payload is present.
- `authHeaders`: headers forwarded only to same-origin model requests.
- `authHeadersForUrl(url, context)`: explicit per-URL headers. Static
  `authHeaders` are withheld when `context.sameOrigin` is false.
- `fetchTimeoutMs`: abort timeout for network model requests.
- `modelCache`: optional cache map keyed by resolved model URL. It may serve several
  boards.
- `maxModelBytes`: maximum bytes per fetched resource; defaults to 134217728.
- `maxModelResources`: maximum fetched main/sidecar resources per scope;
  defaults to 256.
- `maxModelTotalBytes`: maximum aggregate fetched bytes per scope; defaults to 536870912.

## Model Archive Export

### `PcbModelArchiveExporter.buildArchive(options?)`

Builds a ZIP archive from resolved `components` and `externalPlacements`.

Options:

- `archiveBaseName`: base name for the downloaded archive.
- `sceneDescription`: scene description containing resolved external models.
- `modelLoaderOptions`: the same bounded explicit fetch policy used by runtime
  model loading.

Returns:

- `archiveName`;
- `archiveBytes`;
- `exportedEntries`, including `archivePath`, `bundleDirectory`, and
  `companionPaths` for each raw source;
- `skippedEntries`.

## Geometry Factories

The package also exports focused factories used by the runtime:

- `PcbScene3dBoardShapeFactory`
- `PcbScene3dBoardSolderMaskFactory`
- `PcbScene3dCopperFactory`
- `PcbScene3dCopperTextFactory`
- `PcbScene3dDrillVoidFactory`
- `PcbScene3dExternalModels`
- `PcbScene3dPadFactory`
- `PcbScene3dSilkscreenFactory`
- `PcbScene3dViaFactory`

These factories accept Three.js constructors and normalized scene-detail
objects. They are exported for tests and advanced hosts, but most applications
should use `PcbScene3dRuntime` or `PcbScene3dController`. The runtime joins the
meshes of the factories before it draws them, see
[Drawing large boards](rendering.md).

### Copper occlusion geometry

Covered copper is clipped against vertical occlusion prisms at the contour
boundaries. Convex contours are clipped directly; concave contours are
triangulated into convex pieces. Intersection vertices interpolate all three
coordinates, preserving sloped surfaces and vertical relief walls without
recursive mesh subdivision. Sampled circular openings use tangent planes with
at least 32 segments (or the source contour resolution when greater), preventing
copper slivers inside the analytic circle. This keeps mesh growth tied to the
opening boundaries rather than board dimensions or a subdivision depth. Tracks,
arcs, texts, and fill seams of the silkscreen are clipped in the same way.

Repeated external-model package placement uses ownership indexes scoped to one
repair invocation. Input scenes remain mutable: subsequent applications rebuild
the indexes and observe edits to pad and component rows.
