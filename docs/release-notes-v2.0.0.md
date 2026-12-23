# PCB Scene3D Viewer 2.0.0

STEP models are read by [Trislate](https://github.com/SunboX/Trislate), an importer in plain
JavaScript modules. Hosts have to serve another directory for it, so this is a new major version.

- The package depends on `trislate` 1.1.1 or later. The WebAssembly importer is gone, and with it
  its worker, its binary, and its license texts.
- Hosts serve the directory `node_modules/trislate/src/` as it is at `/node_modules/trislate/src/`.
  The viewer starts `browser/import-worker.mjs` from there as a module worker, one per loader, and
  imports `index.mjs` where Web Workers are missing. Nothing is compiled or bundled for it.
- Models that lie far from their origin, colors of single faces, and units are treated as before.
- Meshes with 64-bit numbers, as the importer returns them, are drawn with 32-bit numbers, because
  WebGL has no other buffers. They are moved to their origin first, so nothing is lost.

## For hosts with an importer of their own

`PcbScene3dStepLoader` takes two options, and both follow the new importer:

- `stepWorkerFactory` returns a worker that answers `{ id, format, buffer, params }` with
  `{ id, result }`.
- `importerLoader` resolves to an object with `ReadStepFile(content, params)`.

## Verification

- 7,237 STEP models of the KiCad library were read with the earlier importer and with Trislate, with
  the settings of the viewer. All of them open. 6,435 give the same positions, normals, triangles,
  names, and colors, 646 the same number of triangles, and 156 other triangles on the same surfaces.
- The areas of 34 models differ by more than 0.1 percent. In the largest of these differences the
  body of Trislate is closed, and that of the earlier importer has holes or covers areas twice.
- Reading all of these models one after the other takes 28 percent less time in Node.js. The slowest
  model needs 9.0 instead of 10.5 seconds. One model in ten takes more than twice as long as before.
- Large boards that the viewer exported are read back with every part and color: a board of 405 parts
  and 39,900 triangles gives the same result as before, in the same time.
