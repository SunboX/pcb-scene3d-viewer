import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dCopperDetailFilter } from '../src/PcbScene3dCopperDetailFilter.mjs'

test('PcbScene3dCopperDetailFilter hides KiCad copper covered by solder mask', () => {
    const filtered = PcbScene3dCopperDetailFilter.resolve({
        sourceFormat: 'kicad',
        detail: {
            pads: [{ id: 'pad-a' }],
            tracks: [
                { id: 'covered-track' },
                { id: 'open-track', solderMaskOpening: true }
            ],
            arcs: [
                { id: 'covered-arc' },
                { id: 'open-arc', solderMaskExpansion: 2 }
            ],
            fills: [
                { id: 'covered-fill' },
                { id: 'open-fill', solderMaskOpening: true }
            ],
            polygons: [
                { id: 'covered-zone' },
                { id: 'open-zone', solderMaskExpansion: 2 }
            ],
            copperTexts: [
                { id: 'covered-text' },
                { id: 'open-text', solderMaskOpening: true }
            ],
            vias: [
                { id: 'default-covered-via' },
                {
                    id: 'tented-via',
                    isTentingTop: true,
                    isTentingBottom: true
                },
                { id: 'open-via', isTentingBottom: false }
            ]
        }
    })

    assert.deepEqual(filtered.pads, [{ id: 'pad-a' }])
    assert.deepEqual(
        filtered.tracks.map((track) => track.id),
        ['open-track']
    )
    assert.deepEqual(
        filtered.arcs.map((arc) => arc.id),
        ['open-arc']
    )
    assert.deepEqual(
        filtered.fills.map((fill) => fill.id),
        ['open-fill']
    )
    assert.deepEqual(
        filtered.polygons.map((polygon) => polygon.id),
        ['open-zone']
    )
    assert.deepEqual(
        filtered.copperTexts.map((text) => text.id),
        ['open-text']
    )
    assert.deepEqual(
        filtered.vias.map((via) => via.id),
        ['open-via']
    )
    assert.equal(
        PcbScene3dCopperDetailFilter.shouldRenderStandaloneVias({
            sourceFormat: 'kicad'
        }),
        false
    )
    assert.equal(
        PcbScene3dCopperDetailFilter.shouldRenderStandaloneVias({
            sourceFormat: 'kicad',
            detail: {
                vias: [{ id: 'default-covered-via' }]
            }
        }),
        false
    )
    assert.deepEqual(
        PcbScene3dCopperDetailFilter.resolveStandaloneVias({
            sourceFormat: 'kicad',
            detail: {
                vias: [
                    { id: 'default-covered-via' },
                    {
                        id: 'tented-via',
                        isTentingTop: true,
                        isTentingBottom: true
                    },
                    { id: 'open-via', isTentingBottom: false }
                ]
            }
        }).map((via) => via.id),
        ['open-via']
    )
    assert.deepEqual(
        PcbScene3dCopperDetailFilter.resolveCoveredStandaloneVias({
            sourceFormat: 'kicad',
            detail: {
                vias: [
                    { id: 'default-covered-via' },
                    {
                        id: 'tented-via',
                        isTentingTop: true,
                        isTentingBottom: true
                    },
                    { id: 'open-via', isTentingBottom: false }
                ]
            }
        }).map((via) => via.id),
        ['default-covered-via', 'tented-via']
    )

    const covered = PcbScene3dCopperDetailFilter.resolveCoveredByMask({
        sourceFormat: 'kicad',
        detail: {
            fills: [
                { id: 'covered-fill' },
                { id: 'open-fill', solderMaskOpening: true }
            ],
            polygons: [
                { id: 'covered-zone' },
                { id: 'open-zone', solderMaskExpansion: 2 }
            ]
        }
    })
    assert.deepEqual(
        covered.fills.map((fill) => fill.id),
        ['covered-fill']
    )
    assert.deepEqual(
        covered.polygons.map((polygon) => polygon.id),
        ['covered-zone']
    )
})

test('PcbScene3dCopperDetailFilter keeps KiCad copper text with matching mask text', () => {
    const filtered = PcbScene3dCopperDetailFilter.resolve({
        sourceFormat: 'kicad',
        coordinateSystem: 'kicad-3d-y-up',
        board: { centerY: 200 },
        texts: [
            {
                value: 'OPEN_LABEL',
                layer: 'F.Mask',
                side: 'front',
                x: 100,
                y: 275,
                rotation: 0,
                mirrored: false
            }
        ],
        detail: {
            copperTexts: [
                {
                    id: 'open-label',
                    value: 'OPEN_LABEL',
                    layer: 'F.Cu',
                    side: 'front',
                    x: 100,
                    y: 125,
                    rotation: 0,
                    mirrored: false
                },
                {
                    id: 'covered-label',
                    value: 'COVERED_LABEL',
                    layer: 'F.Cu',
                    side: 'front',
                    x: 140,
                    y: 125,
                    rotation: 0,
                    mirrored: false
                }
            ]
        }
    })

    assert.deepEqual(
        filtered.copperTexts.map((text) => text.id),
        ['open-label']
    )
})

test('PcbScene3dCopperDetailFilter keeps KiCad scene-space copper text with matching mask text', () => {
    const filtered = PcbScene3dCopperDetailFilter.resolve({
        sourceFormat: 'kicad',
        coordinateSystem: 'kicad-3d-y-up',
        board: { centerY: 200 },
        texts: [
            {
                value: 'OPEN_LABEL',
                layer: 'F.Mask',
                side: 'front',
                x: 100,
                y: 275,
                rotation: 0,
                mirrored: false
            }
        ],
        detail: {
            copperTexts: [
                {
                    id: 'open-label',
                    value: 'OPEN_LABEL',
                    layer: 'F.Cu',
                    side: 'front',
                    x: 100,
                    y: 275,
                    rotation: 0,
                    mirrored: false
                },
                {
                    id: 'covered-label',
                    value: 'COVERED_LABEL',
                    layer: 'F.Cu',
                    side: 'front',
                    x: 140,
                    y: 275,
                    rotation: 0,
                    mirrored: false
                }
            ]
        }
    })

    assert.deepEqual(
        filtered.copperTexts.map((text) => text.id),
        ['open-label']
    )
})

test('PcbScene3dCopperDetailFilter hides Altium copper covered by solder mask', () => {
    const filtered = PcbScene3dCopperDetailFilter.resolve({
        sourceFormat: 'altium',
        detail: {
            tracks: [
                { id: 'covered-track' },
                { id: 'open-track', solderMaskOpening: true }
            ],
            arcs: [
                { id: 'covered-arc' },
                { id: 'open-arc', solderMaskExpansion: 2 }
            ],
            copperTexts: [
                { id: 'covered-text' },
                { id: 'open-text', solderMaskOpening: true }
            ],
            vias: [
                {
                    id: 'tented-via',
                    isTentingTop: true,
                    isTentingBottom: true,
                    solderMaskExpansion: 4
                },
                { id: 'open-via', isTentingTop: false }
            ]
        }
    })

    assert.deepEqual(
        filtered.tracks.map((track) => track.id),
        ['open-track']
    )
    assert.deepEqual(
        filtered.arcs.map((arc) => arc.id),
        ['open-arc']
    )
    assert.deepEqual(
        filtered.copperTexts.map((text) => text.id),
        ['open-text']
    )
    assert.deepEqual(
        filtered.vias.map((via) => via.id),
        ['open-via']
    )
    assert.equal(
        PcbScene3dCopperDetailFilter.shouldRenderStandaloneVias({
            sourceFormat: 'altium'
        }),
        false
    )
    assert.equal(
        PcbScene3dCopperDetailFilter.shouldRenderStandaloneVias({
            sourceFormat: 'altium',
            detail: {
                vias: [{ id: 'open-via', isTentingTop: false }]
            }
        }),
        true
    )
    assert.deepEqual(
        PcbScene3dCopperDetailFilter.resolveStandaloneVias({
            sourceFormat: 'altium',
            detail: {
                vias: [
                    { id: 'tented-via', isTentingTop: true },
                    { id: 'open-via', isTentingTop: false }
                ]
            }
        }).map((via) => via.id),
        ['open-via']
    )
})

test('mixed vias reach only the mask pass with the opposite face still open', () => {
    const top = { isTentingTop: true, isTentingBottom: false }
    const bottom = { isTentingTop: false, isTentingBottom: true }
    const both = { isTentingTop: true, isTentingBottom: true }
    const oneFlag = { isTentingTop: false }
    const open = { isTentingTop: false, isTentingBottom: false }
    const detail = { vias: [top, bottom, both, oneFlag, open] }

    for (const sourceFormat of ['altium', 'kicad', 'gerber', 'generic']) {
        const scene = { sourceFormat, detail }
        const covered =
            PcbScene3dCopperDetailFilter.resolveCoveredStandaloneVias(scene)
        const exposed =
            PcbScene3dCopperDetailFilter.resolveStandaloneVias(scene)
        assert.deepEqual(covered, [top, bottom, both], sourceFormat)
        assert.deepEqual(exposed, [oneFlag, open], sourceFormat)
        assert.deepEqual(
            PcbScene3dCopperDetailFilter.resolve(scene).vias,
            exposed
        )
        assert.equal(covered[0].isTentingBottom, false)
        assert.equal(covered[1].isTentingTop, false)
    }
})

test('the default covered copper policy also applies to via annuli', () => {
    const detail = { vias: [{ x: 15, y: 30, diameter: 28, holeDiameter: 12 }] }
    for (const sourceFormat of ['altium', 'kicad']) {
        const scene = { sourceFormat, detail }
        assert.deepEqual(
            PcbScene3dCopperDetailFilter.resolveCoveredStandaloneVias(scene),
            detail.vias
        )
        assert.equal(
            PcbScene3dCopperDetailFilter.shouldRenderStandaloneVias(scene),
            false
        )
    }
    const legacy = { detail }
    assert.deepEqual(
        PcbScene3dCopperDetailFilter.resolveCoveredStandaloneVias(legacy),
        []
    )
    assert.deepEqual(
        PcbScene3dCopperDetailFilter.resolveStandaloneVias(legacy),
        detail.vias
    )
})

test('PcbScene3dCopperDetailFilter hides Gerber copper covered by solder mask', () => {
    const sceneDescription = {
        sourceFormat: 'gerber',
        detail: {
            pads: [
                {
                    id: 'plated-pad',
                    x: 20,
                    y: 30,
                    sizeTopX: 70,
                    sizeTopY: 70,
                    holeDiameter: 40,
                    hasSolderMask: true,
                    hasTopSolderMaskOpening: true,
                    hasBottomSolderMaskOpening: true
                },
                {
                    id: 'drill-only',
                    x: 90,
                    y: 30,
                    holeDiameter: 40,
                    hasTopSolderMaskOpening: false,
                    hasBottomSolderMaskOpening: false
                }
            ],
            tracks: [
                { id: 'covered-track', hasSolderMask: true },
                { id: 'open-track', solderMaskOpening: true }
            ],
            arcs: [
                { id: 'covered-arc', hasSolderMask: true },
                { id: 'open-arc', solderMaskExpansion: 2 }
            ],
            fills: [
                { id: 'covered-fill', hasSolderMask: true },
                { id: 'open-fill', solderMaskOpening: true }
            ],
            polygons: [
                { id: 'covered-zone', hasSolderMask: true },
                { id: 'open-zone', solderMaskExpansion: 2 }
            ],
            copperTexts: [
                { id: 'covered-text', hasSolderMask: true },
                { id: 'open-text', solderMaskOpening: true }
            ],
            vias: [
                {
                    id: 'tented-via',
                    isTentingTop: true,
                    isTentingBottom: true
                },
                {
                    id: 'mixed-via',
                    isTentingTop: true,
                    isTentingBottom: false
                },
                {
                    id: 'open-via',
                    isTentingTop: false,
                    isTentingBottom: false
                }
            ]
        }
    }
    const filtered = PcbScene3dCopperDetailFilter.resolve(sceneDescription)

    assert.deepEqual(
        filtered.tracks.map((track) => track.id),
        ['open-track']
    )
    assert.deepEqual(
        filtered.arcs.map((arc) => arc.id),
        ['open-arc']
    )
    assert.deepEqual(
        filtered.copperTexts.map((text) => text.id),
        ['open-text']
    )
    assert.deepEqual(
        filtered.vias.map((via) => via.id),
        ['open-via']
    )
    assert.deepEqual(
        PcbScene3dCopperDetailFilter.resolveStandaloneVias(
            sceneDescription
        ).map((via) => via.id || 'pad-barrel'),
        ['open-via', 'pad-barrel']
    )
    assert.deepEqual(
        PcbScene3dCopperDetailFilter.resolveCoveredStandaloneVias(
            sceneDescription
        ).map((via) => via.id),
        ['tented-via', 'mixed-via']
    )
})

test('PcbScene3dCopperDetailFilter exposes Gerber mask-covered traces separately', () => {
    const sceneDescription = {
        sourceFormat: 'gerber',
        detail: {
            tracks: [
                { id: 'covered-track', hasSolderMask: true },
                { id: 'open-track', solderMaskOpening: true }
            ],
            arcs: [
                { id: 'covered-arc', hasSolderMask: true },
                { id: 'open-arc', solderMaskExpansion: 2 }
            ],
            fills: [
                { id: 'covered-fill', hasSolderMask: true },
                { id: 'open-fill', solderMaskOpening: true }
            ],
            polygons: [
                { id: 'covered-zone', hasSolderMask: true },
                { id: 'open-zone', solderMaskExpansion: 2 }
            ],
            copperTexts: [
                { id: 'covered-text', hasSolderMask: true },
                { id: 'open-text', solderMaskOpening: true }
            ],
            vias: [{ id: 'open-via', isTentingTop: false }]
        }
    }
    const covered = PcbScene3dCopperDetailFilter.resolveCoveredByMask?.(
        sceneDescription
    ) || { tracks: [], arcs: [], copperTexts: [], vias: [] }

    assert.deepEqual(
        covered.tracks.map((track) => track.id),
        ['covered-track']
    )
    assert.deepEqual(
        covered.arcs.map((arc) => arc.id),
        ['covered-arc']
    )
    assert.deepEqual(
        covered.fills.map((fill) => fill.id),
        ['covered-fill']
    )
    assert.deepEqual(
        covered.polygons.map((polygon) => polygon.id),
        ['covered-zone']
    )
    assert.deepEqual(
        covered.copperTexts.map((text) => text.id),
        ['covered-text']
    )
    assert.deepEqual(covered.vias, [])
})

test('PcbScene3dCopperDetailFilter does not repaint tented Gerber vias as pad barrels', () => {
    const standaloneVias = PcbScene3dCopperDetailFilter.resolveStandaloneVias({
        sourceFormat: 'gerber',
        detail: {
            pads: [
                {
                    id: 'copper-flash-at-tented-via',
                    x: 20,
                    y: 30,
                    sizeTopX: 70,
                    sizeTopY: 70,
                    holeDiameter: 40,
                    hasTopSolderMaskOpening: true,
                    hasBottomSolderMaskOpening: true
                },
                {
                    id: 'separate-through-hole-pad',
                    x: 90,
                    y: 30,
                    sizeTopX: 70,
                    sizeTopY: 70,
                    holeDiameter: 40,
                    hasTopSolderMaskOpening: true,
                    hasBottomSolderMaskOpening: true
                }
            ],
            vias: [
                {
                    id: 'tented-via',
                    x: 20,
                    y: 30,
                    diameter: 70,
                    holeDiameter: 40,
                    isTentingTop: true,
                    isTentingBottom: true
                },
                {
                    id: 'open-via',
                    x: 50,
                    y: 30,
                    diameter: 70,
                    holeDiameter: 40,
                    isTentingTop: false,
                    isTentingBottom: false
                }
            ]
        }
    })

    assert.deepEqual(
        standaloneVias.map((via) => via.id || 'pad-barrel'),
        ['open-via', 'pad-barrel']
    )
    assert.equal(standaloneVias[1].x, 90)
})

test('PcbScene3dCopperDetailFilter keeps scenes without mask metadata unchanged', () => {
    const detail = {
        pads: [
            {
                id: 'pad-a',
                x: 20,
                y: 30,
                sizeTopX: 70,
                sizeTopY: 70,
                holeDiameter: 40
            },
            {
                id: 'mechanical-hole',
                x: 90,
                y: 30,
                holeDiameter: 40
            }
        ],
        tracks: [{ id: 'track-a' }],
        vias: [{ id: 'via-a', x: 50, y: 30, diameter: 32, holeDiameter: 14 }]
    }
    const filtered = PcbScene3dCopperDetailFilter.resolve({
        sourceFormat: 'generic',
        detail
    })

    assert.equal(filtered, detail)
    assert.equal(
        PcbScene3dCopperDetailFilter.shouldRenderStandaloneVias({
            sourceFormat: 'generic'
        }),
        true
    )
    assert.deepEqual(
        PcbScene3dCopperDetailFilter.resolveStandaloneVias({
            sourceFormat: 'generic',
            detail
        }),
        [
            { id: 'via-a', x: 50, y: 30, diameter: 32, holeDiameter: 14 },
            {
                x: 20,
                y: 30,
                holeDiameter: 40,
                barrelOnly: true
            }
        ]
    )
})
