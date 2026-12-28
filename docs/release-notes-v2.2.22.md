# PCB Scene3D Viewer 2.2.22

Silver pins and contacts shine like metal in the 3D view. They looked like flat gray plastic before.

![Pin headers of a development board: before on the left, now on the right](images/silver-contacts-v2.2.22.png)

The open NodeMCU development kit board that ECAD Forge shows as its Altium sample, drawn on
2026-12-28. View from the front corner onto the top.

- Since 2.2.14 gold contacts are smooth and have a reflection of their own. Contacts in neutral
  light grays, such as the pins of headers and the leads of packages, now have the same. Their flat
  sides show gradients, and the edges between them are visible from every direction.
- Silver pins that a model draws in several parts shine over their whole length. Shields and cans
  in the same color are thicker than the pins and keep their satin finish.
- Black and colored parts that rest on a pad, such as the housing of a single header pin, stay
  dull. They no longer share a material with the pin inside them.
- Pads, solder, plastics, and models that describe their own metal or bring reflectance maps look
  the same as before.
- Colors of models and exported files stay the same.
