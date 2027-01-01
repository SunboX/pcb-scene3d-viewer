# Library Scope

`pcb-scene3d-viewer` owns reusable browser-side 3D rendering for normalized PCB
scene descriptions.

## In Scope

- Three.js runtime orchestration for PCB scenes.
- Local lighting and cached shadows on either board face. Changes to lighting
  must preserve model and layer colors, selection, visibility, and exports.
- Color-only dark packages stay matte. Identified contacts are metallic even
  with a dark base color. Gold and silver contacts of components, pale tones
  included, shine from every side and over all parts of a pin. Bodies and
  shields in the color of the pins keep their finish, and so do dark or colored
  housings that rest on a pad.
  A silver shell around an insulating insert keeps its satin finish even when
  its mounting tabs rest on pads. Separate pins in the same draw group retain
  their contact finish.
  Closed, recessed orientation marks in dark cases retain the matte case finish.
- Interactive solder on matching exposed lands of populated components.
  Through pins, surface contacts and open edge recesses use the same alloy.
  A lead can end inside the plated barrel. Check each exposed end independently
  and keep the opposite opening free when no pin protrudes there.
  Shape variation is reproducible and limited by the actual lead and pad.
  Solder follows visibility and stays out of exports and component picking.
- Only exposed SMD terminals can receive an outline-based deposit without a
  measured contact. Keep empty through holes open on both faces, even where
  an SMD land overlaps the drill. Exclude declared unplaced parts and mechanical
  features. Seat small, consistent SMD support-plane offsets rigidly on copper.
- Outward surface order on both sides is substrate, substrate with mask, bare
  copper, masked copper and raised print conforming to the local relief.
  Tracks and pours form one continuous surface wherever they overlap.
  If a view gives them separate colors, tracks and texts are completely visible
  on top of pours from every angle and distance.
  Exposed plated holes meet the pad on each side without a seam or a cap
  across the opening. A small inner fillet preserves the straight bore diameter
  and the flat copper at the outer edge.
  Masked via rings meet tracks flush and curve into open bores. Only coated
  portions of the laminate edge receive the adjacent face's color. Each face
  follows live changes to its mask and any nearby custom-colored covered
  pour. Keep the middle of the core and plated walls independent.
  The shaded board has no line overlay on its perimeter. Only print on the
  face towards the camera is visible, including during free rotation.
- Shapes and texts that a board draws into its solder mask open it. Copper below them is
  bare in the interactive view and in assembly exports.
- Board, copper, via, drill, silkscreen, solder-mask, and fallback package mesh
  factories.
- The interactive view and assembly exports clip silkscreen strokes, fills
  and text to each board piece on both sides, including routed cutouts.
  Exported ink forms closed bodies at cut edges. Source graphics stay intact.
- Inverted texts in outline fonts as filled areas with their letters cut out. The
  scene states the area and the place of the letters. The view and assembly
  exports show the same area.
- Exported boards with every hole and cutout open on each face that it reaches,
  below all copper, silkscreen, solder paste, and texts. The bodies are closed,
  so that CAD programs read them as solids. Tracks whose ends meet are one body.
- STEP/STP, WRL/VRML, 3MF, GLB/GLTF, STL, and OBJ model loading and placement
  from canonical bytes, session files, or explicitly enabled URLs.
- Camera presets, centering of selected components, view compensation, selection
  styling, picking, and visibility toggles.
- Ordered self-adjusting render-group and per-component visibility propagation
  backed by the canonical `circuitjson-toolkit` runtime.
- Optional DOM shell/controller helpers for hosts that want ready-made scene
  chrome.
- An assembly export can separate copper surfaces for display. From the board
  outwards, pours come first, then routes and copper text, then pads. Via
  plating sits inside the drilled wall. The default keeps original dimensions.
- ZIP export of resolved component model assets.
- Self-contained raw model bundle export with safe relative GLTF, OBJ, and WRL
  companions.
- CSS for the optional scene shell.
- Direct common CircuitJSON document, prepared context, and element-array
  adaptation with shared index reuse.
- Direct canonical CAD `model_asset` and document/session asset resolution.
- Explicit origin-aware and bounded network model loading.

## Out of Scope

- Parsing Altium, KiCad, Gerber, or other ECAD source files.
- Building format-specific 3D scene descriptions from source documents.
- Host application state, routing, file pickers, drag/drop handling, analytics,
  localization storage, or app navigation.
- Server-side upload behavior or host-owned URL authorization/proxy policy.

## Host Contract

Hosts provide either:

- a common CircuitJSON `DocumentResult`, prepared context, or element array;
- a prepared scene description through `sceneDescription`;
- a `scenePrepClient` with `prepareScene(documentModel, sessionAssets)`; or
- `buildScene(documentModel, { modelRegistry })` plus an optional
  `createModelRegistry(documentModel, sessionAssets)`.

The viewer treats all scene descriptions and model payloads as untrusted input.
