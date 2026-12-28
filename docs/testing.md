# Testing

Run all tests with:

```bash
npm test
```

The test suite covers:

- geometry factories for board solids, pads, vias, drills, solder mask,
  copper, and silkscreen;
- triangles of shapes with many holes, against the buffers of Three.js, and boards with
  thousands of drills within a time limit;
- holes that overlap each other or the edge of the board, among them milled curves and random
  ways: board, solder mask, and export are open where the tool was, and nowhere else;
- drills and pads cut out of artwork and copper: every sampled point is covered exactly
  where it should be, pieces of the silkscreen overlap, and lists of pieces that are used
  again keep nothing of the time before;
- overlapping copper areas below the solder mask: each is compared only with those whose sides it
  meets, and every place is drawn once;
- strokes that name holes: open in bare copper, with walls, and in exported boards, and cut exactly
  as in a general comparison of polygons;
- all kinds of holes below copper, silkscreen, solder paste, and texts of exported boards: open and
  no wider than the drill, also for blind vias, and unchanged bodies where nothing covers a hole;
- areas at random places and with edges on each other, cut as in a general comparison of polygons;
- Git LFS pointers in place of models of every format, in the 3D view and in exports: the
  message names the pointer and the remedy, and files that only resemble one are read;
- models from separate files: an unsymmetric model keeps its place on the board in every view, on
  both sides, turned, and after each change of the view;
- walls of slots: copper for pads that are larger than their slot or that are only its barrel;
- pads with equal outlines and their common shape, copper below turned pads, silkscreen that
  is only cut near its own lines, and the rows of a model that its scene is built from;
- equal meshes that share their corners in GLTF and GLB files, each at its exact place;
- equal corners within a body of GLTF and GLB files: written once, with the place, direction, and
  color of every triangle, also for bodies with more than 65,535 corners;
- tracks whose ends meet as one body of an exported board, in any order and direction, and
  outlines of open, closed, crossing, and very long lines: every sampled point is covered exactly
  where a track lies;
- holes of silkscreen areas in the export and over copper, and the width of cut lines beside
  whole ones;
- round ends of arcs in exported boards, also where they meet each other;
- silkscreen areas with holes below pads of every shape, also across edges and corners;
- texts in outline fonts on shared pictures: a free place for every text, texts that keep a
  picture of their own, and their order below translucent parts;
- instances and joined meshes: the same places, colors, and drawing order as before, for
  made-up groups of all kinds, and the same hits of rays;
- order of the loading stages, the first picture of the board without its drills, the worker
  that builds board and copper beside the artwork, and what is sent to it;
- runtime camera, preset, resizing, selection, and visibility behavior;
- external STEP/STP, WRL/VRML, STL, OBJ, GLTF/GLB, and 3MF live loading;
- loading of the installed STEP importer as module and as worker, face colors of its
  meshes, models far from their origin, and exported STEP boards read back with it;
- two retries when a STEP worker fails before its first message, preserving transferred
  model bytes, the order of queued reads and reuse of identical models. A result or progress
  ends startup, and disposing the loader cancels a pending restart;
- depth separation between solder mask and substrate on both board faces at
  distant zoom levels, plus clearance for moved and hidden components.
- model ZIP archive export;
- place, turn, and faces of made-up boards and models in the exported assembly,
  for scenes that count `y` up or down, compared with the view;
- place, turn, and colors of the pictures on the faces of an exported board, and the
  simple bodies a board file describes, beside the ones of the view;
- place, turn, alignment, and size of models, generated bodies, and texts of CircuitJSON
  boards in the view beside the export, for all sources of the rows;
- simple bodies and selection frames measured by pads and holes, on both sides of the
  board and for all sources of the rows, and what the inspector calls the drawn body;
- rotations of CircuitJSON models around all axes on both sides of the board, against
  `Euler` of Three.js, in the view and in the export;
- mirrored and turned texts of KiCad boards on both sides, also where the mirror contradicts
  the side;
- all nine places of a text beside its anchor, on copper and on the silkscreen;
- mirrored and turned texts of CircuitJSON boards on both sides, with and without a
  statement in the row;
- area, winding, pictures, and closed edges of boards and copper with notches in WRL, GLTF, and
  STEP files, as solids and as triangles;
- flat faces with inner edges in STEP solids, and closed bodies with holes in a row;
- VRML nodes, units of glTF files, and the syntax of STEP files;
- units, components, model parts, colors, and pictures of 3MF files in the assembly export, and
  their unit in the view;
- colors of one made-up body as STEP, WRL, OBJ, GLTF, and 3MF model and as body of the
  board file, in the view and in exported GLB, WRL, and STEP files;
- material files of OBJ models: folders, equal names, missing and unreadable files, and
  raw model archives;
- sizes of made-up VRML, OBJ, and STL bodies in the view, the assembly, and part
  archives, with every way to state their unit;
- optional shell renderer and CSS contract;
- worker-client request routing.
- canonical document/context/array parity and prepared-index reuse.
- direct canonical `model_asset`, document-asset, and session-asset resolution.
- descriptor-safe asset alias and resolved-metadata handling.
- lazy, context-cached canonical asset indexing and exact documentation samples.
- path-exact model/cache/archive identities and same-basename collision cases.
- several boards on one STEP loader or `modelCache`: models of one stream, path, id, or name stay
  apart, equal contents are read once, and a broken model is named by its own part.
- local-only companion attachment, WRL texture network blocking, explicit URL
  fetch/cache retries, and project-relative GLTF sidecars.
- same-origin static authentication, explicit per-URL headers, and per-resource,
  resource-count, and aggregate fetch limits shared with sidecars.
- raw archive parity for canonical text, bytes, data, files, URLs, and 3MF,
  including source basenames and safe GLTF/OBJ/WRL companion subtrees.
- shared-normalizable legacy routing, proof-aware preparation, exact-case asset
  selection, ambiguity-safe folded lookup, and faux-board shell parity.
- canonical polygon-plated pill slots, including rotation-local pad extents,
  independent outer/drill angles, and 45/90-degree board-space regressions;
- legal rectangular and square drill apertures through adapter, substrate,
  pad-local, plating, drill-void, and assembly-export boundaries;
- disjoint multi-board and multi-panel substrate, outline, solder-mask, and
  export geometry, plus the real Gerber project-to-viewer path in ECAD Forge.
- assembly export progress stages, item counts, and unchanged English progress
  messages.
- component picks and the hover state of the pointer: hidden components, parts
  behind the board, dragging, touch, and view changes under a resting mouse.
- centering of selected components with the real Three.js camera and
  OrbitControls: position, direction, zoom, glide, and interruptions.

Tests use fake scene descriptions and fake model payloads only. Do not add
customer, vendor, or source-derived fixture identifiers.

Use focused tests for behavior changes. Parser and scene-description builder
tests belong in the format-specific toolkits, not in this viewer package.

Run performance guards with:

```bash
npm run benchmark:exact-geometry
npm run benchmark:context-assets
```

The context-asset benchmark verifies that unreferenced assets are never indexed
and repeated builds reuse one context-owned canonical alias index.

To time the first build of a dense copper pour, run the optional test in isolation.

```bash
PCB_SCENE3D_RUN_COPPER_COLD_PATH_PERFORMANCE=1 npm test -- tests/pcb-scene3d-copper-cold-path.test.mjs
```

The test measures the first covered mesh with 10,000 corners, including the side walls.
It compares that time with a warmed surface-only build. Run each sample in a fresh process
on an otherwise quiet machine. The regular suite separately checks triangle order, the
number of normal computations and the lighting normals on the walls.
