# PCB Scene3D Viewer 1.3.10

Assembly geometry progress reports a machine-readable `stage` beside the unchanged English `message`. Counted stages add `completed` and `total`, the numbers the message shows, so hosts can translate the STEP, WRL and GLB export progress. The stages are `board`, `copper-tracks`, `copper-arcs`, `copper-fills`, `pads`, `vias`, `copper-texts`, `silkscreen-tracks`, `silkscreen-arcs`, `silkscreen-fills`, `silkscreen-texts`, `paste`, `models` and `complete`. See `PcbAssemblyGeometryBuildProgress` in the [API documentation](api.md).
