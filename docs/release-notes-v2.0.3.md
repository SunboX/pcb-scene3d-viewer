# PCB Scene3D Viewer 2.0.3

Small views, parts without a model, and the inspector of a selected part, corrected after a test
of every feature in Firefox. The faults showed in every browser.

- A view below 320 pixels in width or height was drawn for 320 pixels and squeezed into its
  place, so round parts became oval. Every view is now drawn in its real size.
- A view narrower than high cut off the board at its sides. It now sees more above and below
  instead, and the whole board is visible after opening.
- Parts of KiCad boards without a model were drawn as thin needles, because these boards state
  no size of a body. Their fallback bodies now cover the pads and holes of the part, and so does
  the frame around a selected part. Test points, fiducials, and mounting holes have no body.
- The inspector called such a body "External model". It now names what is drawn: a loaded model,
  a body of the board file, or a fallback body.
- Exported boards contain no body whose size was only measured at the pads, because pads do not
  tell whether a part has a body at all. A model that is left out on request is still replaced
  by one.
- The folders in the archive of 3D models have the name of the footprint. With CircuitJSON
  documents all of them had the kind of the part, for example `simple_chip`.
- The inspector shows the side of the board in the language of the page.
- Buttons and fields of the inspector keep the keyboard focus after each step, although the
  inspector is drawn anew.

## Compatibility

- New fields of a scene component: `measuredBody` holds the size and place of a measured body,
  `renderFallbackBody` is `false` for parts that have none. `body` keeps its meaning.
- `getComponentSourceType(designator)` of the controller tells as what a part is drawn.
- Wide views show the board as before. The field of view grows only below a proportion of 1.2.
