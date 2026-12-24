# Generated geometry workers

The browser runtime builds the board body, solder mask, drill interiors,
outline and deferred copper in a dedicated module worker. These stages call
the same geometry factories as the synchronous API. The worker transfers
vertex attributes and index buffers with material groups, bounds and scene
hierarchy; the runtime restores the buffers without repeating triangulation.
Material properties, linear color values, transforms, visibility and shared
resource references are retained. Equal pads, vias and drill walls arrive as
instances, whose places are a buffer as well. Instances that differ in more
than their places are refused.

The worker receives the scene once and keeps it for the copper. The message
contains the board, its copper and drills, but neither models nor fonts. Of the
artwork it only contains the fills of the silkscreen, because they hide copper.

The runtime requests the board and the copper before it sets up its view, so
the worker computes in the meantime. The first picture shows the board without
its drills and openings, and the controls work already. The exact board replaces
it as soon as it is there. The copper joins the scene after the artwork, and the
worker ends when it has arrived. Without a worker the page builds the exact
board after the first picture, and the copper after the artwork.
The existing readiness promise includes the completed board and copper stages.
Disposing the runtime terminates the worker, cancels pending requests and
releases generated geometry and materials, including a result that arrives
after disposal.

`PcbScene3dPreloader.preload()` starts the worker before a view opens, and the
controller does so while the scene is prepared. The next runtime with the
default options takes this worker. One that fails before that is dropped, and
the runtime starts its own.

By default the worker is loaded relative to the viewer source module and uses
`/node_modules/three/build/three.module.js`, matching the runtime's default
Three.js loader. Hosts must serve the worker's module graph with resolvable
dependency imports; document import maps are not inherited by module workers.
Bundlers can instead provide a worker factory through
`hooks.geometryWorkerOptions.workerFactory` and set
`hooks.geometryWorkerOptions.threeModuleUrl` to the same Three.js module used
by their runtime. Passing `workerFactory: null` disables the worker. These
options do not introduce a remote service or upload scene contents.

If workers are unavailable, blocked, fail to load, cannot clone a request or
return an unreadable result, the runtime falls back to the original geometry
factories after yielding a frame. This preserves complete geometry; the
synchronous fallback can still block the UI during triangulation. An
unresponsive request falls back after 120 seconds, configurable through
`hooks.geometryWorkerOptions.requestTimeoutMs`.
