# PCB Scene3D Viewer 2.2.0

- Local studio lighting and board shadows show the difference between matte
  plastic cases, tinned contacts, exposed copper and solder. Recessed pin
  markers on dark packages retain the case finish.
- The interactive view adds solder to exposed component lands, including
  through holes and castellated edges. Where no lead profile is available,
  the viewer estimates a deposit from the pad. A board file without placement
  flags may show solder on positions omitted from a particular assembly.
- Covered traces and copper pours share one height and one default finish.
  Explicit per-view colors remain available. Exposed plated holes meet their
  lands without a gap and curve gently into the bore.
- Raised silkscreen follows the local board surface. The cut edges show the
  laminate texture and pick up the adjacent solder-mask color.

These display effects run locally. They leave the source design and exported
assembly geometry unchanged. The public entry points and Three.js version
remain the same as in 2.1.9.
