import assert from 'node:assert/strict'
import test from 'node:test'
import { ExportedBoardFixtures } from './helpers/ExportedBoardFixtures.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const SIDES = /** @type {const} */ (['top', 'bottom'])

/**
 * Export the same print on both faces. Each remaining piece must be a
 * closed body, including along edges introduced by the cut.
 * @param {object} print Silkscreen records.
 * @param {object} [board] Changes to the rectangular board.
 * @param {object} [detail] Other board features.
 * @returns {ReturnType<typeof ExportedBoardFixtures.build>} Bodies and coverage lookup.
 */
async function exportPrint(print, board = {}, detail = {}) {
    const source = structuredClone(print)
    const result = await ExportedBoardFixtures.build(
        { ...detail, silkscreen: { top: print, bottom: print } },
        {
            minX: -100,
            minY: -90,
            widthMil: 200,
            heightMil: 180,
            thicknessMil: 60,
            centerX: 0,
            centerY: 0,
            ...board
        }
    )
    assert.deepEqual(print, source)
    for (const mesh of result.meshes) {
        if (mesh.name.startsWith('silkscreen-')) {
            assert.equal(ExportedBoardFixtures.openEdges(mesh), 0, mesh.name)
        }
    }
    return result
}

test('outside labels disappear and a letter crossing the edge ends on it', async () => {
    // The anchor is outside the edge at y = 240. Part of the letter is inside.
    const label = {
        x: 320,
        y: 246,
        value: 'I',
        sizeX: 60,
        sizeY: 60,
        thickness: 8,
        hAlign: 'center',
        vAlign: 'center'
    }
    const { meshes } = await exportPrint(
        { texts: [label, { ...label, y: 310 }] },
        { minX: 220, minY: 60, centerX: 320, centerY: 150 }
    )
    for (const side of SIDES) {
        const labels = meshes.filter(({ name }) =>
            name.startsWith('silkscreen-' + side)
        )
        assert.deepEqual(
            labels.map(({ name }) => name),
            ['silkscreen-' + side + '-text-1']
        )
        const ys = labels[0].vertices.map(([, y]) => y)
        assert.ok(Math.max(...ys) > -80)
        assert.ok(Math.abs(Math.min(...ys) + 90) < 1e-6)
    }
})

test('the full stroke width and round caps are clipped, including a partial arc', async () => {
    const { covers } = await exportPrint({
        tracks: [{ x1: -94, y1: -85, x2: 94, y2: -85, width: 20 }],
        arcs: [
            {
                x: 92,
                y: 0,
                radius: 32,
                width: 12,
                startAngle: 0,
                sweepAngle: 180
            }
        ]
    })
    for (const side of SIDES) {
        assert.ok(covers('silkscreen', side, -99, -85))
        assert.ok(covers('silkscreen', side, 0, -89))
        assert.ok(covers('silkscreen', side, 99, -85))
        assert.ok(covers('silkscreen', side, 99, 31))
        assert.ok(!covers('silkscreen', side, -101, -85))
        assert.ok(!covers('silkscreen', side, 0, -91))
        assert.ok(!covers('silkscreen', side, 101, -85))
        assert.ok(!covers('silkscreen', side, 101, 31))
    }
})

test('a print follows a concave outline, a routed opening and its own hole', async () => {
    const points = [
        ...PolygonFixtures.ring(-100, -90, 100, -90, 100, 90),
        ...PolygonFixtures.ring(25, 90, 25, 10, -25, 10, -25, 90),
        { x: -100, y: 90 }
    ]
    const cutouts = [PolygonFixtures.rectangle(-70, 35, -50, 55)]
    const fills = [
        {
            points: PolygonFixtures.rectangle(-120, -40, 120, 110),
            holes: [PolygonFixtures.rectangle(50, 35, 70, 55)]
        }
    ]
    const { covers } = await exportPrint(
        { fills },
        { points, cutouts },
        {
            fills: [1, 32].map((layerId) => ({ ...fills[0], layerId })),
            paste: { top: { fills }, bottom: { fills } }
        }
    )
    for (const side of SIDES) {
        assert.ok(covers('silkscreen', side, 0, 9))
        assert.ok(covers('silkscreen', side, 26, 50))
        assert.ok(!covers('silkscreen', side, 0, 11))
        for (const x of [-60, 60]) {
            assert.ok(!covers('silkscreen', side, x, 45))
            assert.ok(covers('silkscreen', side, x, 56))
        }
        assert.ok(!covers('silkscreen', side, 110, 30))
        assert.ok(covers('copper', side, 110, 30))
        assert.ok(covers('paste', side, 110, 30))
    }
})

test('a line across two board pieces becomes separate solids on each face', async () => {
    const contours = [
        { points: PolygonFixtures.rectangle(-100, -90, -20, 90) },
        { points: PolygonFixtures.rectangle(20, -90, 100, 90) }
    ]
    const { meshes, covers } = await exportPrint(
        { tracks: [{ x1: -80, y1: 0, x2: 80, y2: 0, width: 12 }] },
        { contours }
    )
    for (const side of SIDES) {
        const pieces = meshes.filter(({ name }) =>
            name.startsWith('silkscreen-' + side)
        )
        assert.equal(pieces.length, 2)
        assert.ok(covers('silkscreen', side, -21, 0))
        assert.ok(covers('silkscreen', side, 21, 0))
        assert.ok(!covers('silkscreen', side, 0, 0))
    }
})

test('ink on a round board stops at its curved edge and keeps blind vias side-specific', async () => {
    const segments = [
        { type: 'arc', x: 0, y: 0, radius: 90, startAngle: 0, sweepAngle: 360 }
    ]
    const vias = [
        {
            x: 45,
            y: 45,
            holeDiameter: 16,
            diameter: 24,
            layers: ['top', 'inner1']
        }
    ]
    const { covers } = await exportPrint(
        { fills: [{ points: PolygonFixtures.rectangle(30, 30, 80, 80) }] },
        { minX: -90, widthMil: 180, segments },
        { vias }
    )
    for (const side of SIDES) {
        assert.ok(covers('silkscreen', side, 63, 63))
        assert.ok(!covers('silkscreen', side, 64, 64))
        assert.equal(covers('silkscreen', side, 45, 45), side === 'bottom')
    }
})

test('a rectangle with only a center and size clips the print before export translation', async () => {
    const board = {
        centerX: 350,
        centerY: -270,
        widthMil: 180,
        heightMil: 100,
        thicknessMil: 60
    }
    const print = {
        fills: [{ points: PolygonFixtures.rectangle(200, -360, 500, -180) }]
    }
    const { meshes } = await ExportedBoardFixtures.build(
        { silkscreen: { top: print, bottom: print } },
        board
    )
    for (const prefix of ['board', 'silkscreen-top', 'silkscreen-bottom']) {
        const part = meshes.find(({ name }) => name.startsWith(prefix))
        assert.ok(part, prefix)
        assert.equal(ExportedBoardFixtures.openEdges(part), 0, prefix)
        const xs = part.vertices.map(([x]) => x)
        const ys = part.vertices.map(([, y]) => y)
        assert.deepEqual([Math.min(...xs), Math.max(...xs)], [-90, 90])
        assert.deepEqual([Math.min(...ys), Math.max(...ys)], [-50, 50])
    }
})

test('a panel opening leaves print on an independent board inside it', async () => {
    const frame = {
        points: PolygonFixtures.rectangle(-100, -90, 100, 90),
        cutouts: [PolygonFixtures.rectangle(-80, -70, 80, 70)]
    }
    for (const x of [0, 40]) {
        const island = {
            points: PolygonFixtures.rectangle(x - 20, -20, x + 20, 20)
        }
        const { covers } = await exportPrint(
            {
                fills: [
                    { points: PolygonFixtures.rectangle(-110, -105, 110, 105) }
                ]
            },
            { contours: [frame, island] }
        )
        for (const side of SIDES) {
            assert.ok(covers('silkscreen', side, x, 0))
            assert.ok(!covers('silkscreen', side, -60, 0))
            assert.ok(covers('silkscreen', side, -90, 0))
        }
    }
})
