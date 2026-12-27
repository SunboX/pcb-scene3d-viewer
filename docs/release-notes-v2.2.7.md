# PCB Scene3D Viewer 2.2.7

If a connection breaks while the STEP worker loads its modules, the viewer now
starts a fresh worker and sends it the same model. The first model keeps its
place in the queue, including when several components share it.

- The viewer makes up to two more attempts, after 100 ms and 400 ms. It reports
  the failure if the third start also fails.
- A progress message or a result ends the startup phase. Import errors from
  the reader still reach the caller immediately.
- Closing the viewer cancels a pending restart. The loader makes a fresh copy
  of the original model bytes only when it needs to resend them.
