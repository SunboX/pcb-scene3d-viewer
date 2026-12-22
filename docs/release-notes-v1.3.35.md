# PCB Scene3D Viewer 1.3.35

Copper areas on inner layers no longer lie on the top of a board.

- A `pcb_copper_pour` on an inner layer has no polygon in a scene that is built from
  CircuitJSON, neither in the 3D view nor in exported boards. Until now it was drawn on the
  top. Traces on inner layers were left out before.
- Pours on the outer layers, and those without a layer, are drawn as before.

## Verification

- A made-up board with ten shapes on each of three copper layers was compared with the STEP
  export of KiCad 10: both outer faces are the same, and nothing of the inner layer is there.
