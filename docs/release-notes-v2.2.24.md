# PCB Scene3D Viewer 2.2.24

Call `setSelectedNet(name)` on the controller or runtime to highlight
tracks, arcs, pads and vias in cyan with a blue outline. Visible components
and their pins cover the highlight. Plane fills stay in the background so
you can follow the connections even when a ground plane covers the board.

The highlight follows both faces through rotation and zoom. Hiding copper
hides the highlight. Pass an empty string to clear the selection. Neither
operation moves the camera or changes exported geometry.

CircuitJSON scenes retain net names during worker preparation. See the
[API](api.md) and [rendering guide](rendering.md) for selection and colors.
