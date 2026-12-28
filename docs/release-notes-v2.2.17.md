# PCB Scene3D Viewer 2.2.17

Gold contacts that a model draws in several parts now shine over their whole length in the 3D view.
Before, only the part in the hole or on the pad was metal, and the visible shaft looked like plastic.
Shrouded pin headers, pin sockets, coaxial connectors and radio modules were among them.

- Once a gold contact is confirmed on the board, other parts of the same model count as contacts too
  if they have exactly its color and none of their pieces is thicker than a confirmed contact.
- Bodies in the color of their pins, locating pegs, textured parts and exported files stay the same.
- Gold parts that are thicker than the confirmed contacts, and models without any gold contact on
  the board, look as before.
