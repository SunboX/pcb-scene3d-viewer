# PCB Scene3D Viewer 2.1.0

The progress of a 3D view follows the time that is over. Until now, a line on the silkscreen
counted as much as a component model. Models load in the order of their size, so the progress of a
board with one large model stood just below 100 percent for most of the time.

- Every row of `onProgress` carries `overall`, the finished share of the loading time from 0 to 1.
  The viewer estimates the time of each part from the lines, pads, and drills of the board and from
  the size and format of its models. Models that cannot be loaded, because the board only names
  them, count next to nothing.
- The progress also moves while a single STEP model is being read. Trislate 1.3.0 sends it from
  the import worker. Rows of the `models` stage then name the file in `model`.
- Every component appears in the view as soon as its model is loaded. Until now the view was not
  drawn again before the last model was there, unless somebody moved it. A board could show 65 of
  66 loaded models in the progress, but none of them in the picture.
- Models that are given as bytes load in the order of their size, like all others. Until now they
  came last.

On a board with a model of 28 megabytes, the longest pause of the progress went down from 12.2 to
0.8 seconds of a loading time of 14.8 seconds. The view draws at most once per frame while models
load. That does not make the loading time longer.

## Compatibility

- Rows keep their other fields. Only the first row of the `board` stage lost `work`, an
  undocumented field with the numbers of records.
- The callback of `PcbScene3dExternalModels.loadIntoScene()` gets the finished share and the name of
  the model in a third argument.
- Meshes, options, and messages have the same content as before.
