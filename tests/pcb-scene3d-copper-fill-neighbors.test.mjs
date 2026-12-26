import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dCopperFactory } from '../src/PcbScene3dCopperFactory.mjs'
import { PcbScene3dCopperFillPolygonBoolean } from '../src/PcbScene3dCopperFillPolygonBoolean.mjs'

/** Areas per row and rows of the made-up copper layer. */
const COLUMNS = 20
const ROWS = 15

/** Size of one area and the steps to the next ones, in mil. */
const WIDTH = 100
const HEIGHT = 60
const STEP_X = 80
const STEP_Y = 100

/**
 * Builds rows of rectangles that overlap along each row. The order jumps
 * across the board, so that neighbors do not follow on each other.
 * @returns {{ layerId: number, points: { x: number, y: number }[] }[]}
 */
function createOverlappingRows() {
    const count = COLUMNS * ROWS
    return Array.from({ length: count }, (_unused, index) => {
        const place = (index * 7) % count
        const x = (place % COLUMNS) * STEP_X
        const y = Math.floor(place / COLUMNS) * STEP_Y
        return {
            layerId: 1,
            points: [
                { x, y },
                { x: x + WIDTH, y },
                { x: x + WIDTH, y: y + HEIGHT },
                { x, y: y + HEIGHT }
            ]
        }
    })
}

/**
 * Builds a small square as the pad of a via.
 * @param {number} x Middle of the pad.
 * @param {number} y Middle of the pad.
 * @returns {{ layerId: number, points: { x: number, y: number }[] }}
 */
function createSquare(x, y) {
    return {
        layerId: 1,
        points: [
            { x: x - 10, y: y - 10 },
            { x: x + 10, y: y - 10 },
            { x: x + 10, y: y + 10 },
            { x: x - 10, y: y + 10 }
        ]
    }
}

/**
 * Builds a plane of 1000 by 400 mil with a clear square of 100 mil in it.
 * @returns {{ layerId: number, points: { x: number, y: number }[], holes: { x: number, y: number }[][] }}
 */
function createPlane() {
    return {
        layerId: 1,
        points: [
            { x: 0, y: 0 },
            { x: 1000, y: 0 },
            { x: 1000, y: 400 },
            { x: 0, y: 400 }
        ],
        holes: [
            [
                { x: 450, y: 150 },
                { x: 550, y: 150 },
                { x: 550, y: 250 },
                { x: 450, y: 250 }
            ]
        ]
    }
}

/**
 * Builds the copper of one face below the solder mask.
 * @param {object[]} polygons Copper areas.
 * @returns {any}
 */
function buildCoveredCopper(polygons) {
    return PcbScene3dCopperFactory.buildMaskCoveredGroup(
        THREE,
        { tracks: [], arcs: [], polygons },
        5,
        -5,
        (x, y) => ({ x, y }),
        { unionCoveredLayerPrimitives: true }
    )
}

/**
 * Sums the areas of all triangles that face away from the board.
 * @param {any} group Copper of one face.
 * @returns {number}
 */
function sumUpperFaces(group) {
    let sum = 0
    group.traverse((mesh) => {
        if (!mesh.isMesh) return
        const position = mesh.geometry.getAttribute('position')
        for (let index = 0; index < position.count; index += 3) {
            const [ax, ay, bx, by, cx, cy] = [0, 1, 2].flatMap((corner) => [
                position.getX(index + corner),
                position.getY(index + corner)
            ])
            const doubled = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
            sum += Math.max(0, doubled / 2)
        }
    })
    return sum
}

test('Covered copper areas are compared with the areas beside them only', (t) => {
    const compared = t.mock.method(
        PcbScene3dCopperFillPolygonBoolean,
        'resolveRemainingLoopSets'
    ).mock

    buildCoveredCopper(createOverlappingRows())

    assert.equal(compared.callCount(), COLUMNS * ROWS)
    const earlierAreas = compared.calls.map(
        ({ arguments: [, polygons] }) => polygons.length
    )
    // One area touches two others at most, one on its left, one on its right.
    assert.equal(Math.max(...earlierAreas), 2)
    // Every overlap is resolved once, by the later one of both areas.
    assert.equal(
        earlierAreas.reduce((sum, count) => sum + count, 0),
        (COLUMNS - 1) * ROWS
    )
})

test('Covered copper areas that overlap are drawn once', () => {
    const drawn = sumUpperFaces(buildCoveredCopper(createOverlappingRows()))
    const rowLength = (COLUMNS - 1) * STEP_X + WIDTH

    assert.ok(Math.abs(drawn - rowLength * HEIGHT * ROWS) < 1, String(drawn))
})

test('Copper that lies in a plane is not compared with its corners', (t) => {
    const compared = t.mock.method(
        PcbScene3dCopperFillPolygonBoolean,
        'resolveRemainingLoopSets'
    ).mock
    const inPlane = [createSquare(100, 100), createSquare(900, 300)]
    const inClearSquare = createSquare(500, 200)
    const overEdge = createSquare(1000, 200)

    const drawn = sumUpperFaces(
        buildCoveredCopper([createPlane(), ...inPlane, inClearSquare, overEdge])
    )

    // The plane and the square on its own are drawn as they are. Only the
    // square over the edge needs a comparison with the plane.
    assert.deepEqual(
        compared.calls.map(({ arguments: [, polygons] }) => polygons.length),
        [0, 0, 1]
    )
    const plane = 1000 * 400 - 100 * 100
    assert.ok(Math.abs(drawn - (plane + 400 + 200)) < 1, String(drawn))
})

test('A plane that follows on the copper in it covers the rest', () => {
    const squares = [
        createSquare(100, 100),
        createSquare(500, 200),
        createSquare(1000, 200)
    ]

    const drawn = sumUpperFaces(buildCoveredCopper([...squares, createPlane()]))

    const plane = 1000 * 400 - 100 * 100
    assert.ok(Math.abs(drawn - (plane + 400 + 200)) < 1, String(drawn))
})
