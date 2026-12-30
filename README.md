<!--
SPDX-FileCopyrightText: 2026 André Fiedler

SPDX-License-Identifier: CC-BY-SA-4.0
-->

# PCB Scene3D Viewer

[![AI-assisted PRs welcome](https://img.shields.io/badge/AI--assisted_PRs-welcome-brightgreen)](https://github.com/SunboX/pcb-scene3d-viewer/blob/main/AI_POLICY.md)

Reusable browser-side 3D PCB viewer utilities for normalized ECAD scene
descriptions and canonical CircuitJSON documents.

This package renders scene descriptions produced by packages such as
`altium-toolkit/scene3d` and `kicad-toolkit/scene3d`. It does not parse ECAD
source files and does not build format-specific scene data. Hosts that already
have CircuitJSON can pass a common `DocumentResult`, a prepared
`CircuitJsonDocumentContext`, or an element array directly to the controller or
runtime.

The package was extracted from [ECAD Forge](https://ecadforge.app/), where it
is used for browser-based PCB 3D scene rendering. Its runtime, geometry
factories, model loading, component picking, view presets, archive export,
GLTF/GLB assembly writing, and optional DOM shell can be reused by other
browser-based ECAD tools.

Version 1.3.0 renders the CircuitJSON 1.2 fidelity contract directly: exact
oval and rounded pads, filled and mirrored silkscreen, copper text and cutouts,
surface-aware blind/buried vias, collision-safe model assets, and a consistent
light FR-4 substrate edge. See the
[1.3.0 release notes](docs/release-notes-v1.3.0.md).

Version 1.3.1 renders side-specific tented Gerber vias without recoloring the
plated drill wall. Covered surfaces receive a solder-mask ring above the copper
annulus, mixed top/bottom states remain independent, and fully open Gerber vias
retain the exposed-copper path. See the
[1.3.1 release notes](docs/release-notes-v1.3.1.md).

Version 1.3.2 applies render-group and component visibility through a
self-adjusting dependency graph, so persistent runtimes repair only the stage
affected by a known toggle or structural revision. It also keeps tented copper
below mask surfaces, avoids duplicate pad barrels for filtered vias, and
short-circuits non-subdividing copper-fill clipping without changing its
observable geometry. See the
[1.3.2 release notes](docs/release-notes-v1.3.2.md).

Version 1.3.3 preserves validated STEP source anchors and avoids applying a
second quarter-turn when the imported assembly envelope proves that its depth
and height axes are already exchanged. See the
[1.3.3 release notes](docs/release-notes-v1.3.3.md).

Version 2.1.0 reports the progress of a 3D view in step with the time it takes, also while a
single large model is being read, and shows every component as soon as its model is loaded.
See the [2.1.0 release notes](docs/release-notes-v2.1.0.md).

Version 2.1.1 shows a board while its drills and its copper are still being computed, cuts copper
with less memory, and draws many texts in outline fonts from a few textures. See the
[2.1.1 release notes](docs/release-notes-v2.1.1.md).

Version 2.1.2 keeps the models of several boards apart when one STEP loader or one `modelCache`
serves them all. See the [2.1.2 release notes](docs/release-notes-v2.1.2.md).

Version 2.1.3 keeps milled curves and all other holes that overlap open, in 3D and in exported
boards. See the [2.1.3 release notes](docs/release-notes-v2.1.3.md).

Version 2.1.4 keeps the holes of silkscreen areas open in exported boards and shows the copper
below them. See the [2.1.4 release notes](docs/release-notes-v2.1.4.md).

Version 2.1.5 opens boards with many pads up to three times faster and writes much smaller GLB
files. See the [2.1.5 release notes](docs/release-notes-v2.1.5.md).

Version 2.1.6 cuts pads out of silkscreen areas exactly, also across their edges and holes. See the
[2.1.6 release notes](docs/release-notes-v2.1.6.md).

Version 2.2.0 adds local studio lighting, modeled solder joints, raised printing and
rounded plating at open holes. See the [2.2.0 release notes](docs/release-notes-v2.2.0.md).

Version 2.2.1 keeps the round ends of arcs in exported boards. See the
[2.2.1 release notes](docs/release-notes-v2.2.1.md).

Version 2.2.2 opens boards with many copper areas below the solder mask faster, opens tracks and
arcs at the holes that they name, and can give slots in copper areas a wall of copper. See the
[2.2.2 release notes](docs/release-notes-v2.2.2.md).

Version 2.2.3 shows separate model files the right way round in the bottom view. See the
[2.2.3 release notes](docs/release-notes-v2.2.3.md).

Version 2.2.4 keeps empty through holes open on both faces. Surface pads still receive solder
around overlapping drills. See the [2.2.4 release notes](docs/release-notes-v2.2.4.md).

Version 2.2.5 tells when a 3D model is only a Git LFS pointer. See the
[2.2.5 release notes](docs/release-notes-v2.2.5.md).

Version 2.2.6 keeps all holes of exported boards open below copper, silkscreen, solder paste,
and texts. See the [2.2.6 release notes](docs/release-notes-v2.2.6.md).

Version 2.2.7 retries the waiting model if the STEP worker fails during startup.
See the [2.2.7 release notes](docs/release-notes-v2.2.7.md).

Version 2.2.8 keeps fine traces visible without black streaks when you zoom out.
See the [2.2.8 release notes](docs/release-notes-v2.2.8.md).

Version 2.2.9 shows solder on exposed through pins and short tabs even when their modeled
sections end inside the board. See the [2.2.9 release notes](docs/release-notes-v2.2.9.md).

Version 2.2.10 clips silkscreen to the board outline on both faces in the 3D view.
See the [2.2.10 release notes](docs/release-notes-v2.2.10.md).

Version 2.2.11 makes GLB files of exported boards about two to twelve times smaller. See the
[2.2.11 release notes](docs/release-notes-v2.2.11.md).

Version 2.2.12 clips exported silkscreen to each board piece on both faces. See the
[2.2.12 release notes](docs/release-notes-v2.2.12.md).

Version 2.2.13 puts the filled areas of inverted texts where the source has them, in the view and
in exported boards. See the [2.2.13 release notes](docs/release-notes-v2.2.13.md).

Version 2.2.14 gives gold-plated pins and contacts a metallic shine. See the
[2.2.14 release notes](docs/release-notes-v2.2.14.md).

Version 2.2.15 updates the color along cut edges as the mask and nearby coated pours change.
See the [2.2.15 release notes](docs/release-notes-v2.2.15.md).

Version 2.2.16 speeds up the first build of dense copper pours. See the
[2.2.16 release notes](docs/release-notes-v2.2.16.md).

Version 2.2.17 gives gold contacts that a model draws in several parts a metallic shine over their
whole length. See the [2.2.17 release notes](docs/release-notes-v2.2.17.md).

Version 2.2.18 removes thin lines along the cut edges of shaded boards. See the
[2.2.18 release notes](docs/release-notes-v2.2.18.md).

Version 2.2.21 aligns the placement of imported models in the viewer and assembly
exports. It also adds independent control of solder, static bodies and editable
copper colors. See the [2.2.21 release notes](docs/release-notes-v2.2.21.md).

Version 2.2.20 can separate overlapping copper faces in assembly exports for display.
See the [2.2.20 release notes](docs/release-notes-v2.2.20.md).

Version 2.2.24 highlights a selected net beneath the visible components and pins.
See the [2.2.24 release notes](docs/release-notes-v2.2.24.md).

Version 2.2.25 gives texts in outline fonts the width that they have in Altium Designer. See the
[2.2.25 release notes](docs/release-notes-v2.2.25.md).

Version 2.2.26 no longer draws parts twice whose footprint still names an old model file. See the
[2.2.26 release notes](docs/release-notes-v2.2.26.md).

Version 2.2.23 keeps silver connector shells satin while their pins stay polished.
See the [2.2.23 release notes](docs/release-notes-v2.2.23.md).

Version 2.2.22 gives silver pins and contacts a metallic shine, as gold ones already have.
See the [2.2.22 release notes](docs/release-notes-v2.2.22.md).

Version 2.2.19 keeps covered tracks completely visible on pours of another color. See the
[2.2.19 release notes](docs/release-notes-v2.2.19.md).

Version 2.1.8 uses Three.js 0.188.0 and keeps drill walls facing into each hole regardless of
the direction of the outline. See the [2.1.8 release notes](docs/release-notes-v2.1.8.md).

Version 2.0.8 needs less memory for the 3D view of very large boards. See the
[2.0.8 release notes](docs/release-notes-v2.0.8.md).

Version 2.0.7 opens large boards many times faster and draws them with far fewer meshes. See the
[2.0.7 release notes](docs/release-notes-v2.0.7.md).

Version 2.0.6 draws texts below their anchor that are centered sideways only.
See the [2.0.6 release notes](docs/release-notes-v2.0.6.md).

Version 2.0.4 turns slanted texts of KiCad boards as KiCad does, whether they are mirrored or not.
See the [2.0.4 release notes](docs/release-notes-v2.0.4.md).

Version 2.0.3 draws small views and parts without a model in their real proportions. See the
[2.0.3 release notes](docs/release-notes-v2.0.3.md).

Version 2.0.2 leaves all copper of inner layers out of the outer faces of a board. See the
[2.0.2 release notes](docs/release-notes-v2.0.2.md).

Version 2.0.1 exports pads with the shape of the 3D view, round corners included. See the
[2.0.1 release notes](docs/release-notes-v2.0.1.md).

Version 2.0.0 reads STEP models with [Trislate](https://github.com/SunboX/Trislate), in
plain JavaScript modules without WebAssembly. See the
[2.0.0 release notes](docs/release-notes-v2.0.0.md).

Version 1.3.37 draws the line around filled shapes on the silkscreen. See the
[1.3.37 release notes](docs/release-notes-v1.3.37.md).

Version 1.3.39 places the outline of drilled pads where CircuitJSON puts it. See the
[1.3.39 release notes](docs/release-notes-v1.3.39.md).

Version 1.3.38 draws pads with an outline of their own in full. See the
[1.3.38 release notes](docs/release-notes-v1.3.38.md).

Version 1.3.36 draws small texts in outline fonts without dark edges in the 3D view. See the
[1.3.36 release notes](docs/release-notes-v1.3.36.md).

Version 1.3.35 leaves copper areas on inner layers out of the outer faces of a board. See
the [1.3.35 release notes](docs/release-notes-v1.3.35.md).

Version 1.3.34 shows texts in outline fonts on copper, as Altium boards have them, and
turns outline texts on the top side the right way. See the
[1.3.34 release notes](docs/release-notes-v1.3.34.md).

Version 1.3.33 fills boards and copper with notches right in every exported file. See the
[1.3.33 release notes](docs/release-notes-v1.3.33.md).

Version 1.3.32 writes the texts of a board as letters into exported boards, where they were
blocks. See the [1.3.32 release notes](docs/release-notes-v1.3.32.md).

Version 1.3.31 draws texts on the bottom of CircuitJSON boards the right way round, and
turns mirrored texts the right way. See the
[1.3.31 release notes](docs/release-notes-v1.3.31.md).

Version 1.3.30 turns models of CircuitJSON boards around all axes, on both sides of the
board. See the [1.3.30 release notes](docs/release-notes-v1.3.30.md).

Version 1.3.29 shows OBJ models in the colors of their material files. See the
[1.3.29 release notes](docs/release-notes-v1.3.29.md).

Version 1.3.27 puts copper on the board side and at the angle it has on the board, in the 3D
view and in exported boards. See the [1.3.27 release notes](docs/release-notes-v1.3.27.md).

Version 1.3.26 puts the pictures of 3MF models onto exported GLTF and GLB boards. See
the [1.3.26 release notes](docs/release-notes-v1.3.26.md).

Version 1.3.25 exports boards in the colors of their models. See the
[1.3.25 release notes](docs/release-notes-v1.3.25.md).

Version 1.3.23 exports boards with their 3MF models and draws 3MF files in the unit
that they state. See the [1.3.23 release notes](docs/release-notes-v1.3.23.md).

Version 1.3.22 shows CircuitJSON boards of other programs the right way round, and
aligns their models as the export does. See the
[1.3.22 release notes](docs/release-notes-v1.3.22.md).

Version 1.3.21 puts pictures of the board faces onto the exported board, in place
and the right way round, and exports the simple bodies that a board file describes.
See the [1.3.21 release notes](docs/release-notes-v1.3.21.md).

Version 1.3.20 exports assemblies as the board is, not as its mirror image, writes
glTF files in meters, and reads `Transform` nodes of VRML models. See the
[1.3.20 release notes](docs/release-notes-v1.3.20.md).

Version 1.3.19 shows VRML models of CircuitJSON boards in their true size. See the
[1.3.19 release notes](docs/release-notes-v1.3.19.md).

Version 1.3.18 tells components apart that share a designator: only the picked one
is highlighted, inspected, and exported. See the
[1.3.18 release notes](docs/release-notes-v1.3.18.md).

Version 1.3.17 lets the host write all texts of a mounted view again after a
change of the language, without a new scene. See the
[1.3.17 release notes](docs/release-notes-v1.3.17.md).

Version 1.3.16 keeps the same place of the board in the middle when the view
switches between top and bottom. See the
[1.3.16 release notes](docs/release-notes-v1.3.16.md).

Version 1.3.15 shows the footprint of CircuitJSON components in the inspector and
keeps long inspector titles clear of the visibility button. See the
[1.3.15 release notes](docs/release-notes-v1.3.15.md).

Version 1.3.14 moves a component that the host selects to the middle of the view
on request, at the same zoom. See the
[1.3.14 release notes](docs/release-notes-v1.3.14.md).

Version 1.3.12 shows the pointing hand over components that can be clicked, and
clicks no longer reach components behind the board or hidden ones. See the
[1.3.12 release notes](docs/release-notes-v1.3.12.md).

Version 1.3.11 shows the value of the selected component in the inspector.
See the [1.3.11 release notes](docs/release-notes-v1.3.11.md).

Version 1.3.10 adds a machine-readable `stage` with `completed` and `total`
counts to the assembly export progress, beside the unchanged English `message`.
See the [1.3.10 release notes](docs/release-notes-v1.3.10.md).

Version 1.3.9 reports progress within board geometry, artwork and model loads.
See the [1.3.9 release notes](docs/release-notes-v1.3.9.md).

Version 1.3.8 preserves authored 3D body origins and mirrored overlay text
placement. See the [1.3.8 release notes](docs/release-notes-v1.3.8.md).

Version 1.3.7 resolves session models kept in an enclosing project directory
and groups repeated external-model failures. See the
[1.3.7 release notes](docs/release-notes-v1.3.7.md).

Version 1.3.6 requires the matching version of the STEP importer package. Version
1.3.5 reports resource failures of its worker to the current STEP load
and permits a later retry. See the
[1.3.5 release notes](docs/release-notes-v1.3.5.md).

## CircuitJSON 1.1 convergence

Version 1.2.2 accepts the common document and prepared-context shapes returned
by CircuitJSON, Gerber, Altium, and KiCad Toolkit 1.1-compatible APIs. The
adapter requests the shared `elements` index once and reuses it across repeated
scene builds. `PcbScene3dCircuitJsonAdapter.prepare()` exposes that proof-aware
path to hosts. Existing bare arrays are normalized by the shared CircuitJSON
boundary, while legacy parser-compatible hybrid arrays retain their native
builder behavior. Canonical `model_asset` paths and matching document or session
assets are resolved directly by the adapter; hosts do not need an app-side
document transform or resolver wrapper. Document asset indexes are created only
for referenced models and cached through a prepared context. Exact
case-sensitive paths win; case-insensitive fallback is used only when unique.
Polygon-plated holes use the shared CircuitJSON hole primitive model, including
rotation-local `pad_outline` extents and pill-slot width, height, and rotation;
outer-pad and drill rotations remain independent and board-space drill angles
are applied exactly once. Gerber routed slots therefore retain horizontal,
diagonal, and vertical canonical geometry in the viewer. Multiple disjoint
`pcb_board` rows (or multiple `pcb_panel` rows) render as independent substrate,
outline, mask, and export contours instead of dropping every row after the
first.
Legal rectangular and square CircuitJSON drill apertures retain their exact
width, height, and board-space rotation through substrate, pad, and assembly
export meshes.

Canonical documents retain their exact `source.format` as the scene
`sourceFormat`; raw element arrays continue to use `circuitjson`. Routed traces
and copper pours with no authored solder-mask coverage value remain covered,
while `covered_with_solder_mask: false` keeps an explicit opening exposed.
Standard vias likewise default to tented and honor `is_tented: false` as an
explicit opening.

The live runtime loads STEP/STP, WRL/VRML, STL, OBJ, GLTF/GLB, and 3MF from
canonical text/bytes or browser files. Referenced GLTF buffers, OBJ material
libraries, and WRL textures are attached from matching document/session assets
using safe project-relative paths. URL loading is explicit through
`modelLoaderOptions.fetch` or `allowNetworkModelFetch: true`, with optional
headers, timeout, cache, and bounded-resource settings. Static `authHeaders`
stay on the main model origin; `authHeadersForUrl` is the explicit per-URL
override. The model ZIP exporter uses the same policy and writes each raw model
under its original source basename with safe GLTF, OBJ, and WRL companions.

STEP models are read by the installed [`trislate`](https://github.com/SunboX/Trislate)
package, an importer in plain JavaScript modules without WebAssembly. One of its
import workers reads all models of a loader, while runtimes without Web Workers
import the same modules directly. Hosts only need to serve the package directory
`src/` at `/node_modules/trislate/src/`; no build step, copied runtime, global
script, or host-owned worker is required.

## Install

```bash
npm install pcb-scene3d-viewer
```

For local ECAD Forge development, use the sibling checkout:

```json
{
    "dependencies": {
        "pcb-scene3d-viewer": "file:../pcb-scene3d-viewer"
    }
}
```

## Usage

```js
import {
    PcbScene3dController,
    PcbScene3dShellRenderer
} from 'pcb-scene3d-viewer'
import { PcbScene3dBuilder } from 'altium-toolkit/scene3d'

container.innerHTML = PcbScene3dShellRenderer.render(documentModel)

const controller = new PcbScene3dController(
    container.querySelector('[data-scene-3d-viewport]'),
    documentModel,
    {
        buildScene: (nextDocumentModel, options) =>
            PcbScene3dBuilder.build(nextDocumentModel, options),
        createModelRegistry: () => null
    }
)

controller.setSelectedComponent('U1')
```

Canonical document input does not require a format-specific `buildScene`
callback:

```js
import { PcbScene3dController } from 'pcb-scene3d-viewer'
import { Parser } from 'gerber-toolkit'

const document = await Parser.parseAsync({
    fileName: file.name,
    data: await file.arrayBuffer()
})

const controller = new PcbScene3dController(viewportNode, document)
```

## Documentation

- [API](docs/api.md)
- [CircuitJSON usage](docs/circuitjson.md)
- [1.3.5 release notes](docs/release-notes-v1.3.5.md)
- [1.3.6 release notes](docs/release-notes-v1.3.6.md)
- [1.3.22 release notes](docs/release-notes-v1.3.22.md)
- [1.3.21 release notes](docs/release-notes-v1.3.21.md)
- [1.3.20 release notes](docs/release-notes-v1.3.20.md)
- [1.3.19 release notes](docs/release-notes-v1.3.19.md)
- [1.3.18 release notes](docs/release-notes-v1.3.18.md)
- [1.3.17 release notes](docs/release-notes-v1.3.17.md)
- [1.3.16 release notes](docs/release-notes-v1.3.16.md)
- [1.3.15 release notes](docs/release-notes-v1.3.15.md)
- [1.3.14 release notes](docs/release-notes-v1.3.14.md)
- [1.3.12 release notes](docs/release-notes-v1.3.12.md)
- [1.3.11 release notes](docs/release-notes-v1.3.11.md)
- [1.3.10 release notes](docs/release-notes-v1.3.10.md)
- [1.3.9 release notes](docs/release-notes-v1.3.9.md)
- [1.3.8 release notes](docs/release-notes-v1.3.8.md)
- [1.3.7 release notes](docs/release-notes-v1.3.7.md)
- [1.3.3 release notes](docs/release-notes-v1.3.3.md)
- [1.3.2 release notes](docs/release-notes-v1.3.2.md)
- [1.3.1 release notes](docs/release-notes-v1.3.1.md)
- [1.2.2 release notes](docs/release-notes-v1.2.2.md)
- [1.3.0 release notes](docs/release-notes-v1.3.0.md)
- [1.2.1 release notes](docs/release-notes-v1.2.1.md)
- [1.2.0 release notes](docs/release-notes-v1.2.0.md)
- [Model format](docs/model-format.md)
- [Drawing large boards](docs/rendering.md)
- [Testing](docs/testing.md)
- [Library scope](spec/library-scope.md)

## License

This project is available under two licensing options.

### 1. Open-source software license

GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`).

You may use, modify, and distribute this project under the AGPL. If you
distribute modified versions, run modified versions as a network service, or
create larger works based on this project, they must comply with the AGPL,
including source-code availability requirements.

### 2. Commercial/proprietary license

For use in closed-source, proprietary, or otherwise AGPL-incompatible products,
a separate paid commercial license is required.

Commercial licensing contact: https://github.com/SunboX

### Documentation and notices

Documentation and non-code text are licensed under Creative Commons
Attribution-ShareAlike 4.0 (`CC-BY-SA-4.0`) unless otherwise marked.

Copyright (C) 2026 André Fiedler.

Copyright, license, attribution, and source-origin notices must be preserved as
required by the AGPL, CC-BY-SA-4.0, and the notice files in this repository.
See [LICENSE](LICENSE), [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md), and
[NOTICE.md](NOTICE.md).
