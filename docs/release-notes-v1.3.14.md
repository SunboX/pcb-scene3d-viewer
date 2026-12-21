# PCB Scene3D Viewer 1.3.14

A component that the host selects can move to the middle of the 3D view:

```js
controller.setSelectedComponent('U1', { center: true })
```

- The view direction and the zoom stay. The camera slides parallel to the board, so the board keeps its size, also after panning. In the top and bottom view the scale stays the same.
- Only a component that was not selected yet moves the view. A host may pass the current selection again with every render, and a component picked in the 3D view stays where it was clicked.
- The middle of the drawn body counts. Where no body is drawn, the marker on the board does.
- The camera glides for about a quarter of a second. It jumps where the system asks for reduced motion. Dragging, zooming or choosing a preset during the glide continues from its end.
- The camera stays outside of the selected component and within the zoom range of the controls. Where a tall component is selected from very close, the view moves back that far.

Without `center` nothing changes. Hosts that drive `PcbScene3dRuntime` themselves call `centerSelectedComponent()` after `setSelectedDesignator()`.
