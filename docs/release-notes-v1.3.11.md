# PCB Scene3D Viewer 1.3.11

The selection inspector shows the value of the selected component, such as `10k` or `100n`, directly below its designator. Components of a scene description carry it as `value`; the row is left out when a component has none. The CircuitJSON adapter fills `value` from the source component: display labels come first, then the electrical fields. Hosts translate the label with the key `scene3d.value`, whose English fallback is `Value`. See the [model format](model-format.md).
