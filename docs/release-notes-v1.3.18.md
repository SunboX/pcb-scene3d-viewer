# PCB Scene3D Viewer 1.3.18

Components that share a designator can be told apart.

Logos, mounting holes, and footprints without a number often carry the same designator, such as `REF**`. A click on one of them highlighted all of them, and the transform controls moved them together.

- Components, external placements, and static bodies may state a `componentKey`. The view highlights, inspects, centers, and adjusts only the entries with the picked key. The inspector still shows the designator.
- The CircuitJSON adapter writes the key where a designator is repeated. It is the `pcb_component_id`, the same key the board drawing of `circuitjson-toolkit` uses.
- `onComponentSelectionChange` reports the key, and `setSelectedComponent()` takes it. For components with a designator of their own both stay the designator.
- A model takes the place of the fallback body of its own component only, and placement repairs no longer mix the pads of components with one designator.
- Model archives hold one group for each component. The filter by designators accepts keys as well; a designator still selects every component that carries it.
- A CircuitJSON component without a source component is named by its own name or its `pcb_component_id`, as in the board drawing.

Scenes without repeated designators stay as they are. The package needs `circuitjson-toolkit` 1.4.12.
