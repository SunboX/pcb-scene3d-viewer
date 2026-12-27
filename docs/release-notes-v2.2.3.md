# PCB Scene3D Viewer 2.2.3

Models from separate files stand the right way round in the bottom view.

- On boards that count `y` down, such as those of KiCad, the bottom view showed every model from a
  separate file turned by 180 degrees around its origin. Models that are the same from both sides
  and centered on their origin hid this. Parts on the top and on the bottom now stay on their pads
  when the view changes.
- The same applies to models that finish loading while the bottom view is open.

## Compatibility

- Entrypoints and options are unchanged.
- The top and the isometric view, models embedded in Altium boards, texts, and exported boards look
  as before.
