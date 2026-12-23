# PCB Scene3D Viewer 2.0.8

Building the 3D view of very large boards takes less memory. All threads of a page share one limit
of about four gigabytes, and a board with millions of copper corners could go beyond it, which ended
the page.

- The worker that prepares the scene ended only with the view and kept its copy of the board until
  then. It now ends as soon as nobody waits for a scene, before the copper is built. The next scene
  starts a new one.
- The corners of all copper fills of a side were held at the same time, together with their
  triangles as a list of single numbers. Fills are now read one after another, and their triangles
  are collected in one compact buffer. For 2.6 million corners the build adds about 20 instead of
  225 megabytes to the scene.
- The progress of the copper now moves while its fills are built. Until now it stood still for most
  of that time.

## Compatibility

- Meshes, options, and messages have the same content as before.
