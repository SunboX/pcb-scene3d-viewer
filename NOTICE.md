<!--
SPDX-FileCopyrightText: 2026 André Fiedler
SPDX-License-Identifier: CC-BY-SA-4.0
-->

# Attribution and notices

Original project by André Fiedler / SunboX.

Original source repository: https://github.com/SunboX/pcb-scene3d-viewer

This toolkit was extracted from ECAD Forge:
https://github.com/SunboX/ecadforge_app

Copyright (C) 2026 André Fiedler.

When redistributing this project, modified versions, binaries, packaged
applications, or larger works based on this project, preserve the following as
required by the applicable license:

- copyright notices;
- license notices;
- SPDX license identifiers;
- source-origin notices;
- this attribution/notice file, where applicable.

For applications with an "About", "Licenses", or "Legal Notices" screen,
include a reasonable reference to this project and its original author there.

## Source code from other projects

Some modules contain ported source code of other projects. Their licenses apply to
these parts in addition to the license of this project.

### earcut

`src/PcbScene3dPolygonRing.mjs`, `src/PcbScene3dPolygonTriangulator.mjs`, and the tests for
points and corners in `src/PcbScene3dPolygonBridgeIndex.mjs` come from earcut 3.0.2
(https://github.com/mapbox/earcut):

```text
ISC License

Copyright (c) 2024, Mapbox

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

### three.js

`src/PcbScene3dShapeGeometryFactory.mjs` lists the vertices of a shape in the order of
`ExtrudeGeometry` and `ShapeGeometry` of three.js 0.183.2
(https://github.com/mrdoob/three.js) and merges points as they do:

```text
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## Package dependencies

Third-party package dependencies retain their own notices and license terms.
In particular, distributions that include `trislate`, which reads the STEP
models and is available under the GNU GPL v3.0 or later
(https://github.com/SunboX/Trislate), must preserve the notices shipped by that
installed package in:

- `node_modules/trislate/LICENSE.md`;
- `node_modules/trislate/NOTICE`;
- `node_modules/trislate/NOTICE.md`;
- `node_modules/trislate/LICENSES/`.

Package-manager dependencies retain their own licenses.
