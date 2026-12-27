import assert from 'node:assert/strict'
import test from 'node:test'

import { ExportedBoardFixtures } from './helpers/ExportedBoardFixtures.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const SIDES = /** @type {const} */ (['top', 'bottom'])
const LAYERS = { top: 1, bottom: 32 }

/**
 * Builds a pad that is alike on both faces.
 * @param {number} x X coordinate.
 * @param {number} y Y coordinate.
 * @param {number} width Width, or 0 for a hole without copper.
 * @param {number} height Height.
 * @param {object} [fields] Hole and other fields.
 * @returns {object}
 */
function pad(x, y, width, height, fields = {}) {
    return {
        x,
        y,
        rotation: 0,
        shapeTop: 1,
        shapeMid: 1,
        shapeBottom: 1,
        sizeTopX: width,
        sizeTopY: height,
        sizeMidX: width,
        sizeMidY: height,
        sizeBottomX: width,
        sizeBottomY: height,
        holeDiameter: 0,
        ...fields
    }
}

/**
 * Builds a track on one layer.
 * @param {number[]} from Start.
 * @param {number[]} to End.
 * @param {number} width Width.
 * @param {number} [layerId] Layer.
 * @returns {object}
 */
function track([x1, y1], [x2, y2], width, layerId) {
    return { x1, y1, x2, y2, width, layerId }
}

/**
 * Exports the same shapes on boards with and without holes, and expects that
 * only the holes make a difference.
 * @param {'copper' | 'silkscreen' | 'paste'} kind Kind of the shapes.
 * @param {object} shapes Shapes.
 * @param {object[]} vias Vias in the shapes.
 * @returns {Promise<void>}
 */
async function assertOnlyHolesAreOpen(kind, shapes, vias) {
    const drilled = await ExportedBoardFixtures.build({ ...shapes, vias })
    const plain = await ExportedBoardFixtures.build(shapes)
    for (const side of SIDES) {
        for (const { x, y, holeDiameter } of vias) {
            const [inside, outside] = [0.85, 1.3].map((share) =>
                ExportedBoardFixtures.placesIn(
                    PolygonFixtures.circle(x, y, holeDiameter / 2, 24),
                    share
                )
            )
            const isCovered = ([left, low]) =>
                drilled.covers(kind, side, left, low)
            const wasCovered = ([left, low]) =>
                plain.covers(kind, side, left, low)
            const place = kind + ' ' + side + ' ' + x

            assert.ok(inside.some(wasCovered), place + ' needs a shape')
            assert.equal(inside.some(isCovered), false, place)
            const ring = outside.slice(-24)
            assert.deepEqual(ring.map(isCovered), ring.map(wasCovered), place)
        }
    }
    for (const mesh of drilled.meshes) {
        assert.equal(ExportedBoardFixtures.openEdges(mesh), 0, mesh.name)
    }
}

test('Exported copper areas leave every kind of hole open', async () => {
    const cutout = PolygonFixtures.ring(-350, 150, -250, 150, -300, 250)
    const area = PolygonFixtures.rectangle(-550, -400, 550, 400)
    const holes = [
        PolygonFixtures.circle(-400, -200, 10, 24),
        PolygonFixtures.circle(-200, -200, 20, 24),
        PolygonFixtures.rectangle(-50, -210, 50, -190),
        PolygonFixtures.rectangle(170, -220, 230, -180),
        PolygonFixtures.circle(430, -200, 12, 24),
        PolygonFixtures.circle(0, 200, 25, 24),
        PolygonFixtures.circle(200, 200, 20, 24),
        PolygonFixtures.circle(225, 200, 20, 24),
        cutout
    ]
    const { meshes, covers } = await ExportedBoardFixtures.build(
        {
            vias: [{ x: -400, y: -200, diameter: 40, holeDiameter: 20 }],
            pads: [
                pad(-200, -200, 80, 80, { holeDiameter: 40 }),
                pad(0, -200, 180, 80, {
                    holeDiameter: 40,
                    holeShape: 2,
                    holeSlotLength: 140
                }),
                pad(200, -200, 100, 100, {
                    holeDiameter: 40,
                    holeShape: 1,
                    holeWidth: 60,
                    holeHeight: 40
                }),
                pad(400, -200, 120, 60, { holeDiameter: 24, holeOffsetX: 30 }),
                // Holes without copper of their own. Two of them overlap.
                pad(0, 200, 0, 0, { holeDiameter: 50 }),
                pad(200, 200, 0, 0, { holeDiameter: 40 }),
                pad(225, 200, 0, 0, { holeDiameter: 40 })
            ],
            polygons: [{ points: area, layerId: LAYERS.top }],
            fills: [{ points: area, layerId: LAYERS.bottom }]
        },
        ExportedBoardFixtures.board({ cutouts: [cutout] })
    )

    for (const side of SIDES) {
        for (const [index, hole] of holes.entries()) {
            for (const [x, y] of ExportedBoardFixtures.placesIn(hole)) {
                for (const kind of /** @type {const} */ (['copper', 'via'])) {
                    assert.equal(
                        covers(kind, side, x, y),
                        false,
                        side + ' hole ' + index + ' ' + kind
                    )
                }
            }
        }
        for (const [x, y] of [
            [-500, -300],
            [-400, -185],
            [-200, -175],
            [0, -165],
            [430, -185],
            [0, 230],
            [212, 230],
            [-300, 140]
        ]) {
            assert.ok(covers('copper', side, x, y), side + ' ' + x + ' ' + y)
        }
    }
    for (const mesh of meshes) {
        assert.equal(ExportedBoardFixtures.openEdges(mesh), 0, mesh.name)
    }
})

test('Exported tracks and arcs leave the holes at their ends open', async () => {
    const vias = [-300, 0, 300].map((x) => ({
        x,
        y: 0,
        diameter: 50,
        holeDiameter: 30
    }))
    await assertOnlyHolesAreOpen(
        'copper',
        {
            tracks: Object.values(LAYERS).flatMap((layerId) => [
                // One ends in two holes, one runs across the third.
                track([-300, 0], [0, 0], 20, layerId),
                track([300, -150], [300, 150], 60, layerId)
            ]),
            arcs: Object.values(LAYERS).map((layerId) => ({
                layerId,
                x: 0,
                y: 150,
                radius: 150,
                width: 24,
                startAngle: 180,
                sweepAngle: 270
            }))
        },
        vias
    )
})

test('Exported pads leave holes open that belong to others', async () => {
    // Sources may state a hole only at the copper of one face, or place a via in
    // a pad that has no hole.
    const vias = [
        { x: -200, y: 0, diameter: 40, holeDiameter: 24 },
        { x: 210, y: 5, diameter: 30, holeDiameter: 16 }
    ]
    await assertOnlyHolesAreOpen(
        'copper',
        {
            pads: [
                pad(-200, 0, 90, 90),
                pad(200, 0, 100, 60, {
                    shapeTop: 2,
                    shapeMid: 2,
                    shapeBottom: 2,
                    rotation: 30
                })
            ]
        },
        vias
    )
})

test('Exported texts, silkscreen, and solder paste leave holes open', async () => {
    const via = (x, y) => ({ x, y, diameter: 44, holeDiameter: 36 })
    const text = (y) => ({
        x: 300,
        y,
        value: 'HHHHH',
        sizeX: 60,
        sizeY: 60,
        thickness: 9,
        hAlign: 'center',
        vAlign: 'center'
    })
    const area = PolygonFixtures.rectangle(-60, -160, 60, -40)
    const drawings = {
        tracks: [track([-400, 0], [-200, 0], 12)],
        arcs: [{ x: 0, y: 200, radius: 80, width: 16, sweepAngle: 360 }],
        fills: [{ points: area }],
        texts: [text(0)]
    }

    await assertOnlyHolesAreOpen(
        'silkscreen',
        { silkscreen: { top: drawings, bottom: drawings } },
        [via(-300, 0), via(80, 200), via(0, -100), via(300, 0)]
    )
    await assertOnlyHolesAreOpen(
        'paste',
        { paste: { top: drawings, bottom: drawings } },
        [via(0, -100)]
    )
    await assertOnlyHolesAreOpen(
        'copper',
        {
            copperTexts: Object.values(LAYERS).map((layerId) => ({
                ...text(100),
                layerId
            }))
        },
        [via(300, 100)]
    )
})

test('A blind via opens only the face that it reaches', async () => {
    const area = PolygonFixtures.rectangle(-300, -100, 300, 100)
    const vias = [
        ['top', 'inner1'],
        ['inner2', 'bottom'],
        ['top', 'bottom'],
        ['inner1', 'inner2']
    ].map((layers, index) => ({
        x: index * 150 - 225,
        y: 0,
        diameter: 40,
        holeDiameter: 20,
        layers
    }))
    const { covers } = await ExportedBoardFixtures.build({
        vias,
        polygons: Object.values(LAYERS).map((layerId) => ({
            points: area,
            layerId
        }))
    })
    const open = (side) =>
        vias.filter(({ x, y }) => !covers('copper', side, x, y))

    assert.deepEqual(open('top'), [vias[0], vias[2]])
    assert.deepEqual(open('bottom'), [vias[1], vias[2]])
})

test('The wall of a plated hole leaves it as wide as its drill', async () => {
    const { meshes } = await ExportedBoardFixtures.build({
        pads: [pad(0, 0, 200, 60, { holeDiameter: 40 })],
        vias: [
            // A drilled pad has bodies of its own on both faces.
            { x: 0, y: 0, diameter: 200, holeDiameter: 40, barrelOnly: true },
            // No ring of copper is left around this one.
            { x: 300, y: 0, diameter: 24, holeDiameter: 24 },
            { x: -300, y: 0, diameter: 24, holeDiameter: 0 }
        ]
    })
    const radii = ['via-1', 'via-2', 'via-3'].map((name) => {
        const { vertices } = meshes.find((mesh) => mesh.name === name)
        const middle =
            (Math.min(...vertices.map(([x]) => x)) +
                Math.max(...vertices.map(([x]) => x))) /
            2
        const lengths = vertices.map(([x, y]) => Math.hypot(x - middle, y))
        return [Math.min(...lengths), Math.max(...lengths)].map(
            (length) => Math.round(length * 1000) / 1000
        )
    })

    assert.deepEqual(radii, [
        [20, 21],
        [12, 13],
        [12, 12]
    ])
})

test('A via loses the part of its ring that lies in the hole of another', async () => {
    const [left, right] = [-10, 10].map((x) =>
        PolygonFixtures.circle(x, 0, 12, 24)
    )
    const { meshes, covers } = await ExportedBoardFixtures.build({
        vias: [-10, 10].map((x) => ({
            x,
            y: 0,
            diameter: 40,
            holeDiameter: 24
        }))
    })

    for (const [x, y] of [left, right].flatMap((ring) =>
        ExportedBoardFixtures.placesIn(ring)
    )) {
        assert.equal(covers('via', 'top', x, y), false)
        assert.equal(covers('via', 'bottom', x, y), false)
    }
    assert.ok(covers('via', 'top', -26, 0))
    assert.ok(covers('via', 'top', 26, 0))
    for (const mesh of meshes) {
        assert.equal(ExportedBoardFixtures.openEdges(mesh), 0, mesh.name)
    }
})

test('Exported bodies that cover no hole stay as they were', async () => {
    const detail = {
        tracks: [track([-300, 0], [0, 0], 20), track([0, 50], [0, 50], 30)],
        arcs: [
            {
                x: 0,
                y: 200,
                radius: 80,
                width: 16,
                startAngle: 10,
                sweepAngle: 200
            }
        ],
        polygons: [
            {
                points: PolygonFixtures.rectangle(100, -100, 300, 100),
                holes: [PolygonFixtures.circle(200, 0, 40, 24)]
            }
        ],
        pads: [pad(-300, 200, 60, 60), pad(-200, 200, 60, 60, { shapeTop: 2 })],
        copperTexts: [{ x: 0, y: -200, value: 'AB', sizeX: 50, sizeY: 50 }]
    }
    // One drill is far away, one ends exactly where the area begins.
    const drills = [
        pad(-450, -350, 0, 0, { holeDiameter: 40 }),
        pad(200, 0, 0, 0, { holeDiameter: 80 })
    ]
    const plain = await ExportedBoardFixtures.build(detail)
    const drilled = await ExportedBoardFixtures.build({
        ...detail,
        pads: [...detail.pads, ...drills]
    })
    const copper = ({ meshes }) =>
        meshes.filter(({ name }) => !name.startsWith('board'))

    assert.deepEqual(copper(drilled), copper(plain))
})

test('Copper stays where a board keeps its material', async () => {
    // A hole as large as the board would leave nothing of it.
    const board = ExportedBoardFixtures.board()
    const { meshes, covers } = await ExportedBoardFixtures.build(
        {
            tracks: [track([-300, 0], [300, 0], 40)],
            vias: [{ x: 300, y: 0, diameter: 60, holeDiameter: 30 }]
        },
        {
            ...board,
            cutouts: [PolygonFixtures.rectangle(-700, -500, 700, 500)]
        }
    )

    assert.equal(meshes.filter(({ name }) => name === 'board').length, 1)
    assert.ok(covers('copper', 'top', 0, 0))
})

test('A board without an outline is a rectangle with holes', async () => {
    const vias = [{ x: 100, y: 50, diameter: 60, holeDiameter: 30 }]
    const board = ExportedBoardFixtures.board({ segments: [] })
    const build = async (detail) => {
        const { meshes } = await ExportedBoardFixtures.build(detail, board)
        const body = meshes.find(({ name }) => name === 'board')
        return {
            body,
            covers: ExportedBoardFixtures.coverage([body], 'top')
        }
    }
    const plain = await build({})
    const drilled = await build({ vias })

    assert.equal(plain.body.vertices.length, 8)
    assert.equal(plain.body.faces.length, 6)
    assert.ok(plain.covers(100, 50))
    assert.equal(drilled.covers(100, 50), false)
    for (const [x, y] of [
        [100, 80],
        [-599, -449],
        [599, 449]
    ]) {
        assert.ok(drilled.covers(x, y))
    }
    assert.equal(drilled.covers(601, 0), false)
})

test('Copper leaves the cutouts of every contour of a board open', async () => {
    const contour = (left, right) => {
        const { segments } = ExportedBoardFixtures.board()
        const x = (value) => (value < 0 ? left : right)
        const middle = (left + right) / 2
        return {
            segments: segments.map((segment) => ({
                ...segment,
                x1: x(segment.x1),
                x2: x(segment.x2)
            })),
            cutouts: [
                PolygonFixtures.rectangle(middle - 30, -20, middle + 30, 20)
            ]
        }
    }
    const { meshes, covers } = await ExportedBoardFixtures.build(
        { tracks: [track([-400, 0], [400, 0], 20)] },
        ExportedBoardFixtures.board({
            contours: [contour(-600, -100), contour(100, 600)]
        })
    )
    const board = ExportedBoardFixtures.coverage(
        meshes.filter(({ name }) => name.startsWith('board-')),
        'top'
    )

    for (const x of [-350, 350]) {
        assert.equal(board(x, 0), false)
        assert.equal(covers('copper', 'top', x, 0), false)
        assert.ok(covers('copper', 'top', x + 40, 0))
    }
})
