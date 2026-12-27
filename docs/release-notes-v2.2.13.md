# PCB Scene3D Viewer 2.2.13

The filled areas of inverted texts lie where the source has them, in the 3D view and in exported
boards. The viewer put the letters at the place of a text and laid the area around them. Altium
Designer puts the lower left corner of an area with a size of its own there, so such areas were
off by up to their size.

- Scenes can state the area of an inverted text and the place, width, and baseline of its lines in
  the new field `invertedArea`. altium-toolkit does so from 1.4.106 on, with the same numbers as
  in its drawing of the board.
- The letters fill the width that the scene states, also in a browser that lacks their font.
- Exported boards cut the letters out of the same area. They stay within the room of the letters
  in the view, so narrow edges around them are closed.
- Areas of scenes without the new field are measured. One with a size of its own starts at the
  place of the text, keeps the distance `textOffsetMil` from its letters, and grows when it is
  too small.
- All other texts look the same as before.
