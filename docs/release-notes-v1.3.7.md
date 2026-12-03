# pcb-scene3d-viewer 1.3.7

- Session assets now resolve model paths whose authored project directory is a
  copied or archived sub-folder of the project (for example a KiCad backup
  archive kept inside the project). The resolver tries the exact path first,
  then the longest project-relative tail in the nearest enclosing directory,
  and never picks an ambiguous match. See `CircuitJsonModelPathRelocation`.
- Missing model content stays a typed unavailable-content error inside the STEP
  loader, so callers keep deferring it instead of reporting an import failure.
- External-model failures are reported once per distinct error, listing up to
  five affected designators, instead of once per placement.
