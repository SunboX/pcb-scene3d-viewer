# PCB Scene3D Viewer 2.2.31

`CircuitJsonLeftoverModelRows` is part of the `scene3d` entry point. Its new
method `find(rows, findModel)` returns the model rows of a part that remained
from an earlier version of its footprint and that another row replaces. Hosts
that export single parts can leave out the same rows as the 3D view.

`findModel` is the `modelRowMatcher` in the options that
`CircuitJsonCadModelAssetResolver.withSessionAssetResolver` returns.

Scenes and exported assemblies stay the same.
