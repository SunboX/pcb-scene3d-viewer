# CircuitJSON Usage

`pcb-scene3d-viewer` can render common CircuitJSON document envelopes, prepared
document contexts, and serialized element arrays directly. Use this path when
the host application already has CircuitJSON and does not need an Altium,
KiCad, Gerber, or other format-specific scene builder.

## Accepted Input Shapes

- `ecad-toolkit.document.v1` results returned by converged toolkit parsers;
- `CircuitJsonDocumentContext` instances prepared by a host for reuse; or
- dense serialized CircuitJSON element arrays.

Prepared contexts are the fastest repeated-render path because validation and
the adapter's `elements` index are built at most once.

Canonical document envelopes and prepared contexts retain `source.format` as
the normalized scene's `sourceFormat`. Dense element arrays have no canonical
source metadata and therefore use `circuitjson`.

## Direct Controller Input

Pass any accepted CircuitJSON shape as the `documentModel`. The controller
detects direct CircuitJSON input, converts it to the internal render model, and
mounts the runtime without a `buildScene` callback.

```js
import {
    PcbScene3dController,
    PcbScene3dShellRenderer
} from 'pcb-scene3d-viewer'

const circuitJson = [
    {
        type: 'pcb_board',
        pcb_board_id: 'board-1',
        width: 50,
        height: 30,
        thickness: 1.6,
        center: { x: 25, y: 15 }
    },
    {
        type: 'source_component',
        source_component_id: 'source-r1',
        name: 'R1',
        ftype: 'simple_resistor',
        resistance: '10k'
    },
    {
        type: 'pcb_component',
        pcb_component_id: 'pcb-r1',
        source_component_id: 'source-r1',
        layer: 'top',
        center: { x: 20, y: 15 },
        rotation: 90,
        width: 1.6,
        height: 0.8,
        component_height: 0.55
    },
    {
        type: 'pcb_smtpad',
        pcb_smtpad_id: 'pad-r1-1',
        pcb_component_id: 'pcb-r1',
        layer: 'top',
        shape: 'rect',
        x: 19.2,
        y: 15,
        width: 0.7,
        height: 0.9
    },
    {
        type: 'pcb_smtpad',
        pcb_smtpad_id: 'pad-r1-2',
        pcb_component_id: 'pcb-r1',
        layer: 'top',
        shape: 'rect',
        x: 20.8,
        y: 15,
        width: 0.7,
        height: 0.9
    },
    {
        type: 'pcb_trace',
        pcb_trace_id: 'trace-r1-1',
        route: [
            {
                route_type: 'wire',
                x: 18,
                y: 15,
                width: 0.25,
                layer: 'top'
            },
            {
                route_type: 'wire',
                x: 19.2,
                y: 15,
                width: 0.25,
                layer: 'top'
            }
        ]
    }
]

container.innerHTML = PcbScene3dShellRenderer.render(circuitJson)

const controller = new PcbScene3dController(
    container.querySelector('[data-scene-3d-viewport]'),
    circuitJson
)
```

The shell renderer uses the shared CircuitJSON context/index to derive its
board, component, and BOM summary. The controller performs the full render-model
conversion.

## Direct Runtime Input

For custom UI shells, pass the same document, context, or CircuitJSON array
directly to `PcbScene3dRuntime`.

```js
import { PcbScene3dRuntime } from 'pcb-scene3d-viewer'

const runtime = new PcbScene3dRuntime(viewportNode, circuitJson, {
    setDiagnostics: (messages) => renderDiagnostics(messages),
    setSelection: (selection) => renderSelection(selection)
})

await runtime.whenReady()
runtime.setPreset('isometric')
```

## Adapter API

The direct path uses `PcbScene3dCircuitJsonAdapter`. Hosts can call it directly
when they need to inspect or cache the normalized render model.

```js
import { PcbScene3dCircuitJsonAdapter } from 'pcb-scene3d-viewer'

if (PcbScene3dCircuitJsonAdapter.isCircuitJsonModel(circuitJson)) {
    const sceneDescription = PcbScene3dCircuitJsonAdapter.build(circuitJson)
}
```

For repeated builds, prepare and retain the shared context:

```js
import { CircuitJsonDocumentContext } from 'circuitjson-toolkit'
import { PcbScene3dCircuitJsonAdapter } from 'pcb-scene3d-viewer'

const context = CircuitJsonDocumentContext.prepare(document, {
    indexes: ['elements']
})
const firstScene = PcbScene3dCircuitJsonAdapter.build(context)
const secondScene = PcbScene3dCircuitJsonAdapter.build(context)
```

Both builds reuse the same validated model and `elements` index. If the model
contains CAD model references, its canonical document-asset alias index is also
built at most once in the same context. Documents without model references do
not pay that indexing cost.

The viewer exposes the same operation as
`PcbScene3dCircuitJsonAdapter.prepare(document)`. Controller routing uses this
proof-aware path before mounting, so a validated toolkit document is not
validated again. Bare arrays first pass a non-mutating structural predicate and
are then normalized and validated by the shared CircuitJSON context; supported
legacy rows are not rejected by an earlier strict viewer precheck.

Canonical CAD rows may retain a `model_asset` path instead of an explicit
`model_step_url`, `model_glb_url`, or equivalent field. The adapter consumes
that field directly and resolves matching assets from the canonical document
or `sessionAssets`; no document pre-transform or resolver wrapper is required.
Canonical `ToolkitAsset` payloads may expose their immutable `data` through the
shared accessor-backed contract. The resolver recognizes and lazily
materializes those trusted assets before its descriptor-safe viewer copy;
arbitrary accessor-backed session rows remain unread and cannot execute.
For GLTF, OBJ, and WRL main assets, safe project-relative BIN, MTL, and texture
references are attached automatically from the same indexed asset sets.
Session companions take precedence over document companions. Absolute URLs,
parent traversal, and accessor-backed entries are excluded without executing
caller accessors.
`CircuitJsonCadModelAssetResolver.withModelAssetUrls()` remains available when
a separate consumer specifically needs explicit URL fields.

Hosts that need URL policy control can pass a synchronous `modelUrlResolver`.
The adapter records the returned metadata on each external model:

```js
const sceneDescription = PcbScene3dCircuitJsonAdapter.build(circuitJson, {
    modelUrlResolver(url, context) {
        return {
            resolvedUrl: sameOriginProxyUrl(url),
            sameOrigin: context.format === 'step'
        }
    }
})
```

Hosts can also pass `projectBaseUrl` to resolve relative model URLs without a
custom resolver. Package-style `node_modules/...` paths resolve to the
project-origin `/package_files/download` endpoint with package and file-path
query parameters. Package download file paths are normalized under `dist/` when
the source path does not already include it. Model fetching remains opt-in.
Pass `modelLoaderOptions` to the controller or runtime hooks with an injected
`fetch`, or set `allowNetworkModelFetch: true` to use `globalThis.fetch`.
Canonical document bytes and session `File`/`Blob` assets need no network
option. Static `authHeaders` remain on the main model origin. Use
`authHeadersForUrl` for an intentional cross-origin header and
`maxModelBytes`/`maxModelResources`/`maxModelTotalBytes` to adjust the bounded
fetch defaults.
`boardDrillQuality` accepts `low`, `medium`, or `high` and controls generated
circle sampling for direct CircuitJSON drill/cutout geometry. When a
CircuitJSON file has components but no board or panel, `drawFauxBoard: true`
generates a board from component bounds with a 2 mm margin per side.
The optional shell honors the same flag, so component-only documents show the
same faux-board scene controls instead of an empty-state message.
Set `showPcbNotes: true` to render `pcb_note_text`,
`pcb_fabrication_note_text`, note/fabrication path artwork, and courtyard
artwork as silkscreen detail. Notes are hidden by default so manufacturing
annotations do not unexpectedly appear in board previews.
Set `showPcbPaste: true` to render `pcb_solder_paste` as a grey top/bottom
surface overlay. Paste is hidden by default so stencil-only manufacturing data
does not clutter normal board previews.

`isDirectCircuitJsonModel(value)` returns `false` for compatibility arrays that
also carry legacy parser fields such as `pcb`, `schematic`, or `bom`. Those
arrays continue through the host-provided `buildScene` callback so existing
parser integrations keep their source-specific conversion behavior. Canonical
document envelopes and prepared contexts always use the direct CircuitJSON path
regardless of their original source format.

## Units And Coordinates

CircuitJSON input uses millimeters. The adapter converts all board, component,
pad, via, trace, and silkscreen dimensions into mils before handing the scene to
the Three.js runtime.

The board center defaults to `{ x: 0, y: 0 }` when omitted. If no `pcb_panel`
or `pcb_board` element is present, the adapter creates a 25.4 mm by 25.4 mm
board with a 1.6 mm thickness so incomplete test or preview models still
render. With `drawFauxBoard: true`, that fallback board is instead sized around
the PCB component bounds with a minimum 10 mm by 10 mm footprint.

When panels exist, every `pcb_panel` is an independent physical contour and
child `pcb_board` rows are not duplicated as substrate. Without panels, every
`pcb_board` is retained. `board.widthMil`, `heightMil`, and center describe the
aggregate bounds; `board.contours` carries each physical outline, thickness,
and targeted cutouts for runtime rendering and assembly export.

The 3D view and the assembly export read `solder_mask_color` on each board. Use a CSS hex color
such as `#183769` or a common color name such as `black`. The coating is
opaque. In the 3D view the first contour supplies the mask tint for shared
copper details; exported copper has the tint of the board it lies on.
Unknown or missing colors use the default green. `boardColors.surfaceColor`
of a view or an export takes precedence over the file color.

`cad_component` records with `show_as_bounding_box: true` are exported as
procedural component bodies. If `size` or `model_size` is present, those
dimensions drive the generated body; otherwise the paired `pcb_component`
footprint dimensions are used.

When a `cad_component` has no explicit model URL, package footprint metadata
from `footprinter_string`, `footprint_string`, `footprint`, or `package` can
generate a richer fallback body. Common dual-row, quad-row, SOT-style,
through-hole pin-header, passive-chip, pushbutton, testpoint, and TO-style
package strings add simple lead, pin, or terminal geometry while keeping the
plain box fallback for unrecognized package text.

The optional `fabrication_body` on a `pcb_component` supplies measured package
geometry in millimeters. Its `center` lies in the board's coordinate system and
its `size` follows the local package axes. A `pin_grid` can state the number of
rows, total pin count and pitch. The fallback uses this drawing in the viewer
and in exported assemblies while a loaded model retains its original anchor.
A footprint marked unpopulated on either the source or PCB row keeps its pads
and selection but has no model, placeholder or solder.

When neither the rows nor the name of a package tell how large a part is,
the adapter measures its pads and holes. `measuredBody` of the
scene component holds the size, position, and board position of the box that covers
them, and the view draws that box as the simple body and the selection frame around it.
`body` stays as it is, since models are placed with it. A part without a model that has
a single pin or none is a test point, a fiducial, or a mounting hole:
`renderFallbackBody` is `false` there and only the frame uses the measured size.
Assembly exports contain a measured body only in place of a model that was left out,
because pads do not tell whether a part has a body at all.

Layer values resolve as follows:

- `1`, `top`, `front`, `f.cu`, and top-side artwork layer names map to the
  top side.
- `32`, `bottom`, `back`, `b.cu`, and bottom-side artwork layer names map to
  the bottom side.
- Unknown layer values default to the top side.

## Supported Elements

The adapter focuses on renderer-ready PCB geometry and ignores unsupported
CircuitJSON elements instead of failing the whole scene.

| Element type                | Rendered as                                                         |
| --------------------------- | ------------------------------------------------------------------- |
| `pcb_panel`                 | Preferred board/panel size, thickness, center, and optional outline |
| `pcb_board`                 | Board size, thickness, center, and optional outline                 |
| `pcb_cutout`                | Through-board cutout loop                                           |
| `source_component`          | Component designator and package metadata                           |
| `pcb_component`             | Fallback component body and selection target                        |
| `cad_component`             | External model URL metadata and placement data                      |
| `pcb_smtpad`                | Top or bottom SMT pad copper, including pill and polygon pads       |
| `pcb_plated_hole`           | Through-hole pad copper and drill                                   |
| `pcb_hole`                  | Non-plated drill opening                                            |
| `pcb_via`                   | Via copper and drill                                                |
| `pcb_trace`                 | Routed copper track segments and route-derived surface vias         |
| `pcb_copper_pour`           | Top or bottom copper zone polygon                                   |
| `pcb_solder_paste`          | Optional top or bottom paste fill when `showPcbPaste` is enabled    |
| `pcb_silkscreen_line`       | Top or bottom silkscreen stroke                                     |
| `pcb_silkscreen_path`       | Top or bottom routed silkscreen strokes                             |
| `pcb_silkscreen_circle`     | Top or bottom full-circle silkscreen stroke                         |
| `pcb_silkscreen_rect`       | Top or bottom rectangular silkscreen outline                        |
| `pcb_silkscreen_oval`       | Top or bottom oval silkscreen outline                               |
| `pcb_silkscreen_pill`       | Top or bottom pill silkscreen outline                               |
| `pcb_silkscreen_text`       | Top or bottom silkscreen text placeholder                           |
| `pcb_note_text`             | Optional top or bottom note text when `showPcbNotes` is enabled     |
| `pcb_note_line`             | Optional top or bottom note stroke when `showPcbNotes` is enabled   |
| `pcb_note_path`             | Optional top or bottom note path when `showPcbNotes` is enabled     |
| `pcb_note_rect`             | Optional top or bottom note outline when `showPcbNotes` is enabled  |
| `pcb_fabrication_note_text` | Optional fabrication text when `showPcbNotes` is enabled            |
| `pcb_fabrication_note_path` | Optional fabrication path when `showPcbNotes` is enabled            |
| `pcb_courtyard_rect`        | Optional courtyard rectangle when `showPcbNotes` is enabled         |
| `pcb_courtyard_circle`      | Optional courtyard circle when `showPcbNotes` is enabled            |
| `pcb_courtyard_outline`     | Optional courtyard outline when `showPcbNotes` is enabled           |

`cad_component` entries can provide external model URLs and model-local
placement hints. The adapter maps `model_unit_to_mm_scale_factor`,
`model_origin_position`, `model_offset`, `model_origin_alignment`,
`model_object_fit`, `model_board_normal_direction`, and `size` into normalized
model transforms, and maps `show_as_translucent_model` into export/display
opacity metadata.

`model_unit_to_mm_scale_factor` states the millimeters of one unit in the model
file, and 1 without a value. This holds for VRML files too, which state no unit
of their own: a file in tenths of an inch, as KiCad uses them, needs 2.54. The
factor belongs to the file that the row names. When the resolver of the host
delivers a file of another format in its place, such as a STEP model for a
`model_wrl_url`, that file counts in its own unit; a VRML file in place of
another format counts in tenths of an inch, as part libraries write them. The
points of GLB and GLTF files count as this factor says as well, so a file in
meters, as glTF defines them, needs 1000.

CircuitJSON counts `y` up. The toolkits for KiCad and Altium Designer keep the
axes of their source files, which count `y` down, and name the source in
`source_project_metadata.software_used_string`. The adapter states the direction
in `yAxis` and `componentRotation` of the scene. The 3D view and the assembly export
follow it, so both show the board the same way round.

Board outlines can be supplied as `pcb_board.outline`, using an array of points:

```js
{
    type: 'pcb_board',
    outline: [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 50, y: 30 },
        { x: 0, y: 30 }
    ]
}
```

Through-board cutouts can be supplied as polygon, rectangle, or circle
`pcb_cutout` elements. A `pcb_cutout` with `pcb_board_id` only applies when that
board is selected, while cutouts without a board target are global. Rectangular
cutouts support `ccw_rotation`:

```js
{
    type: 'pcb_cutout',
    shape: 'rect',
    center: { x: 25, y: 15 },
    width: 4,
    height: 2,
    ccw_rotation: 45
}
```

Drills can use circular, pill, or rotated pill geometry. `hole_offset_x` and
`hole_offset_y` move the drill center independently of the pad/copper center:

```js
{
    type: 'pcb_plated_hole',
    x: 10,
    y: 8,
    hole_shape: 'rotated_pill',
    hole_width: 0.5,
    hole_height: 1.5,
    hole_offset_x: 0.1,
    hole_offset_y: -0.1,
    outer_diameter: 2
}
```

Polygon-plated slots use the canonical `hole_with_polygon_pad` variant. The
shared CircuitJSON primitive model derives the copper dimensions in the pad's
rotation-local coordinate system and preserves the pill drill dimensions:

```js
{
    type: 'pcb_plated_hole',
    shape: 'hole_with_polygon_pad',
    hole_shape: 'pill',
    x: 10,
    y: 8,
    hole_width: 2.6,
    hole_height: 0.6,
    pad_outline: [
        { x: -1.3, y: -0.3 },
        { x: 1.3, y: -0.3 },
        { x: 1.3, y: 0.3 },
        { x: -1.3, y: 0.3 }
    ]
}
```

This is the same canonical shape emitted for a plated Gerber routed slot; no
format-specific scene adapter is required. `holeRotation` is board-space, so a
45-degree or 90-degree routed slot is applied once even when its outer pad uses
the same rotation. Rectangular outer pads may independently use
`rect_ccw_rotation`, while rotated pill drills use `hole_ccw_rotation`.

SMT pads can use circular, rectangular, rotated rectangular, pill, or polygon
geometry. The `points` of a `polygon` pad are board points. The `pad_outline` of a
`hole_with_polygon_pad` hole counts from its `x` and `y`, and `ccw_rotation` turns
it together with the drill. Rows of KiCad documents without `pad_outline_origin`
hold board points there, as earlier toolkits wrote them. An outline that runs back on itself
to reach a free area or a separate island shows neither the slit nor the bridge.
Pill pads are normalized as rounded rectangles so their copper keeps the
expected capsule outline:

```js
{
    type: 'pcb_smtpad',
    layer: 'top',
    shape: 'rotated_pill',
    x: 12,
    y: 8,
    width: 2,
    height: 1,
    ccw_rotation: 30
}
```

SMT pads, plated holes, and vias honor `is_covered_with_solder_mask` and
`covered_with_solder_mask` when present. `true` keeps the copper under solder
mask, while `false` exposes the copper on the applicable board side. Standard
vias also honor `is_tented`; omitted via tenting defaults to covered on both
sides, while `is_tented: false` retains an explicit opening.

Copper pours can use rectangular, polygon, or B-Rep geometry. Rectangular pours
support `rotation` or `ccw_rotation`; polygon and B-Rep point coordinates are
converted from millimeters to mils. Omitted or true
`covered_with_solder_mask` renders the zone under solder mask, while an
explicit false value exposes the copper. Copper on inner layers is not visible
from outside and is left out: pours, traces, texts, SMT pads, and the thermal
spokes of planes that lie on inner layers only:

```js
{
    type: 'pcb_copper_pour',
    layer: 'top',
    shape: 'rect',
    center: { x: 25, y: 15 },
    width: 8,
    height: 5,
    rotation: 45,
    covered_with_solder_mask: false
}
```

Silkscreen and copper text use `anchor_position` when available, falling back
to `x` and `y`. Independent `font_width` and `font_height`, `stroke_width`,
`source_anchor_alignment`, source layer/type provenance, mirroring, and hidden
state are honored when present. Filled silkscreen shapes retain their fill and
drill/copper cutouts, and bottom-side artwork is mirrored around its authored
anchor instead of being repositioned as top-side text.

`is_mirrored`, or `is_mirrored_from_top_view` of a `pcb_note_text`, states whether a
text is mirrored as seen from the top. A text is mirrored around its anchor first and
turned counter-clockwise by `ccw_rotation` afterwards. Without a statement a text can be
read from its own side: on the bottom it is mirrored, on the top it is not. tscircuit
writes its silkscreen without the field and reads it the same way. An explicit `false`
on the bottom keeps a text that reads backwards from below. Rows of KiCad boards count the
angles of texts on the bottom with the clock as seen from the top, mirrored or not, and all
others against it.

Component model metadata can be supplied on `cad_component` elements with
`model_3mf_url`, `model_step_url`, `model_wrl_url`, `model_glb_url`,
`model_gltf_url`, `model_stl_url`, or `model_obj_url`. The adapter emits
external placement metadata for the host runtime or export pipeline to resolve.

`cad_component.rotation` states the whole position of a model on the board, in
degrees. The angles are intrinsic `XYZ` angles in the axes of the board,
right-handed with `z` out of the top side, so the matrix is `Rx * Ry * Rz`. This is
how tscircuit writes and reads them. A part on the bottom side is turned over by
its angles as well, usually with 180 degrees around `y`, and its turn counts the
other way:

```js
{
    type: 'cad_component',
    cad_component_id: 'cad_u2',
    pcb_component_id: 'pcb_u2',
    source_component_id: 'source_u2',
    position: { x: 12, y: 8, z: -0.8 },
    // A part on the bottom, turned by 30 degrees as seen from the top.
    rotation: { x: 0, y: 180, z: -30 },
    model_step_url: 'models/u2.step'
}
```

Without `rotation` a model follows the side and the turn of its `pcb_component`.
Rows of the toolkits for KiCad and Altium Designer state only the turn of the part
in `rotation.z`. Their models follow the layer, and `model_rotation` holds the turn of
the model in its footprint.

Traces can be supplied as a `route` array. Each adjacent wire point pair becomes
one track segment:

```js
{
    type: 'pcb_trace',
    layer: 'top',
    route: [
        { x: 5, y: 5 },
        { x: 10, y: 5 },
        { x: 10, y: 8 }
    ],
    width: 0.2
}
```

Trace-level or route-entry `covered_with_solder_mask` values control the
rendered opening. Omitted values default to covered; an explicit false value
remains exposed. A route-entry value takes precedence over its trace-level
value.

Route entries with `route_type: 'via'` produce via primitives when their
`from_layer`, `to_layer`, or `layer` touches the top or bottom surface. Adjacent
surface wire segments remain visible through those vias. Inner-only vias and
inner-only wire segments are ignored by the surface-copper view. If a route via
omits `hole_diameter`, `via_hole_diameter`, or `drill_diameter`, the drill
diameter defaults to half of `via_diameter`.

```js
{
    type: 'pcb_trace',
    route: [
        { route_type: 'wire', x: 5, y: 5, width: 0.2, layer: 'top' },
        {
            route_type: 'via',
            x: 8,
            y: 5,
            from_layer: 'top',
            to_layer: 'bottom',
            via_diameter: 0.4
        },
        { route_type: 'wire', x: 8, y: 10, width: 0.2, layer: '32' }
    ]
}
```

## Diagnostics

Malformed CircuitJSON input is rejected by `circuitjson-toolkit` before render
model conversion. Use `PcbScene3dCircuitJsonAdapter.isCircuitJsonModel(value)`
for a cheap guard when accepting untrusted JSON from users, and catch conversion
errors around `build(value)` when you need to show a custom diagnostic.

The viewer never fetches external assets unless the host explicitly enables a
model loader fetch policy. Model URL matching and same-origin/proxy decisions
remain host-owned; canonical document bytes and session files are consumed
directly without an app-side resolver wrapper.
