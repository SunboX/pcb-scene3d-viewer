# PCB Scene3D Viewer 2.0.7

Large boards open many times faster, turn smoothly, and need far less graphics memory. They look
the same as before, except that copper and silkscreen beside some pads are complete now.

- The body and the solder mask of a board with thousands of drills took more than ten seconds,
  because each drill was connected with the outline by a search along all others. They now take
  less than one.
- A silkscreen with thousands of fills and lines over drills and pads took half a minute and now
  takes less than a second. One with a fill over thousands of drills could fail to load at all.
- The copper of most large boards takes less than half of the time. A worker builds it while the
  silkscreen is loading, so the whole board is there sooner.
- Equal pads, vias, and drill walls are drawn as instances of one mesh. The bodies of each model
  and the lines of the silkscreen are joined. While a large board with models was turned, this
  reduced the draw calls per frame from 1,308 to 351 and the data on the graphics card from 152 to
  16 megabytes.
- Texts in a TrueType font are flat plates and no longer drawn twice per frame. On a board with
  hundreds of them the view turns about a third faster.
- The search for the part under the pointer, which runs on every move, takes less than half of
  the time.
- The modules of the view and the worker for the board load while the scene is being prepared, not
  after it. `PcbScene3dPreloader.preload()` loads them even before a view opens.
- Copper and silkscreen beside pads with small round corners and beside long bare tracks are
  complete. Such openings were taken for a wide circle, which cut everything inside of it away.

## Compatibility

- Scenes, options, and the exported factories keep their fields and parameters.
- The meshes below the scene of the runtime changed: pads, vias, and drill walls can be an
  `InstancedMesh`, and the bodies of a loaded model can share one mesh, whose vertices have the
  colors. `userData.scene3dSelection` stays where it was, on the group of each part. See
  [Drawing large boards](rendering.md).
- Rows of `onProgress` carry `background: true` whenever the view does not wait for their stage
  yet. Until now only rows of models did so, and only until the board was there.
- `three` 0.183 is needed as before. Ported parts of earcut and Three.js are named in `NOTICE.md`.
