# PCB Scene3D Viewer 1.3.17

A mounted 3D view can change its language.

- `PcbScene3dController.refreshTexts()` writes all texts of the view again: toolbar, detail toggles, accessible names, the hint or message below the view, the inspector, and the transform controls. Call it after the language behind the `translate` function has changed. The scene is not built again, and camera, toggles, and selection stay.
- The result of a model archive download changes its language, too. Messages that the runtime hands over as finished text stay as they are.
- The shell markup names the message keys of its texts in the attribute `data-scene-3d-i18n`. Hosts can bind texts of their own inside the shell with `PcbScene3dTextBinding.attribute()`.

The words behind the board size and the number of placements stand in a `span` of their own now. The other shell markup only gains the new attribute.
