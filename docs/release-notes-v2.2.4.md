# PCB Scene3D Viewer 2.2.4

Empty through holes stay open on both faces in the interactive 3D view.

- The viewer checks each hole for a pin with a closed cross section. A connector
  can have solder around its fitted pins while the other holes stay open.
- Exposed SMD lands can still carry a shallow solder deposit when the lead is
  missing from the model. If a separate drill crosses the land, the deposit
  follows the remaining copper around the opening.
- Existing exclusions for parts marked as unplaced, test points and mechanical
  features still apply. The viewer leaves board data, exports and colors unchanged.
