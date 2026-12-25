# PCB Scene3D Viewer 2.1.2

A STEP loader that serves several boards gives every board its own models.

- `PcbScene3dStepLoader` recognizes a model that it has read before by its content. Until now it
  went by the name, stream, or path of the model. Every Altium board calls its first embedded model
  `Models/0`, and projects often use the same folders. A host that exported two boards with one
  `PcbAssemblyModelMeshLoader` therefore got models of the first board in the file of the second.
- Two models with the same content are read once, even if their names differ. Repeated parts of a
  board are still read once.
- `modelCache` is keyed by the URL of a download, as documented. Until now, two boards that shared
  this cache could get each other's downloads when their models had the same project path.
- When several parts fail with the same broken model, every message names the model of its own part.

The 3D view was not affected. It uses a new loader for every scene.

## Compatibility

- Options, methods, and results keep their form.
- The content of a model must not change as long as its loader is used.
- `dispose()` of a STEP loader also releases the models that it has read.
- Keys in a `modelCache` that the host fills or reads itself are plain URLs now, without the prefix
  `model:`.
