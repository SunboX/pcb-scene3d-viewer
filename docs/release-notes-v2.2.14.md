# PCB Scene3D Viewer 2.2.14

Gold-plated pins and contacts shine like metal in the 3D view. They looked matte before.

![Two pin headers in a pale and a saturated gold: before on the left, now on the right](images/gold-contacts-v2.2.14.png)

A made-up board with a pin header of the KiCad library in its own tone and in a saturated gold.
Made on 2026-12-28.

- Contacts in a pale gold got the finish of tin, because only saturated tones counted as gold.
  CAD libraries often draw pin headers in such a tone. A pin or a part on a pad is known to be
  metal, so its warm tone is enough now. Parts without contact to a pad are judged as before,
  since beige plastics have the same tone.
- Pins that a model draws as one part in one color, as KiCad's pin headers do, are recognized by
  the plated holes they stand in. Before, such a row counted as a wide body and looked like
  plastic. Locating pegs in holes without copper stay plastic.
- Gold contacts are smoother and have a reflection of their own. Its bands give the flat sides of
  a pin a gradient along their length, and no side turns black.
- Pads, tinned contacts, solder, plastics, and all other surfaces look the same as before, and so
  do models that bring their own reflectance maps.
- Colors of models and exported files stay the same.
