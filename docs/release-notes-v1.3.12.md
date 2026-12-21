# PCB Scene3D Viewer 1.3.12

The mouse pointer shows which components can be clicked. Over a component the canvas of the 3D view carries the class `is-over-component`, and the shipped styles turn the grab hand into the pointing hand. While the view is dragged, the closed hand stays. The pointer is looked up at most once per frame and again after each render, so it also follows zooming, toggles and hidden components under a resting mouse. Touch input does not hover.

Clicks follow what is drawn, exactly like the pointer:

- A component behind the board is no longer selected through the board. Click its visible part, or turn the view.
- Hidden components, hidden fallback bodies and invisible materials are no longer hit.

Hosts with a copy of the 3D styles add one rule before `.scene-3d__canvas:active`:

```css
.scene-3d__canvas.is-over-component {
    cursor: pointer;
}
```
