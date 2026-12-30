# PCB Scene3D Viewer 2.2.26

Parts whose footprint still names an old model file are no longer drawn twice.

Footprints from part libraries often name their 3D model without a folder. Authors then add a second
entry with the right path and turn the model until it fits. ECAD programs skip the first entry, as no
file lies there. The viewer also finds files by their name alone, so it drew both, one of them at the
wrong place or turned.

- If several entries of a part lead to the same file, the one that agrees best with the place of the
  file counts.
- An entry that is found by its file name only does not count if another entry of the part leads to a
  file in its folder.
- Parts with a single entry keep their model, also if its path is out of date. So do parts that show
  one model several times on purpose.
- The same applies to exported boards.
