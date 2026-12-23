import assert from 'node:assert/strict'
import test from 'node:test'

import * as THREE from 'three'

import { PcbAssemblyPadMeshBuilder } from '../src/PcbAssemblyPadMeshBuilder.mjs'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dCopperFactory } from '../src/PcbScene3dCopperFactory.mjs'

const SIDES = /** @type {const} */ (['top', 'bottom'])
const PLACE = { x: 300, y: -120 }
const GRID_SIZE = 280

/**
 * Builds one pad with the same size on both faces.
 * @param {number} width Width in mils.
 * @param {number} height Height in mils.
 * @param {object} [fields] Other fields.
 * @returns {object}
 */
function pad(width, height, fields = {}) {
    return {
        ...PLACE,
        rotation: 0,
        shapeTop: 2,
        shapeMid: 2,
        shapeBottom: 2,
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
 * Describes round corners of both faces.
 * @param {number} top Radius on the top in percent of the shortest side.
 * @param {number} [bottom] Radius on the bottom.
 * @returns {object}
 */
function rounded(top, bottom = top) {
    return {
        hasRoundedRect: true,
        roundedRectShapeTop: 2,
        roundedRectShapeBottom: 2,
        cornerRadiusTop: top,
        cornerRadiusBottom: bottom
    }
}

/**
 * Builds the exported bodies of one pad face.
 * @param {object} source Pad.
 * @param {'top' | 'bottom'} side Board face.
 * @returns {object[]}
 */
function exportedBodies(source, side) {
    return PcbAssemblyPadMeshBuilder.buildAll(
        'pad',
        source,
        side,
        0,
        2,
        [1, 1, 1]
    )
}

/**
 * Collects the triangles of the outer flat face of exported bodies.
 * @param {object[]} bodies Exported bodies.
 * @returns {number[][][]}
 */
function exportedTriangles(bodies) {
    return bodies.flatMap(({ vertices, faces }) =>
        faces
            .map((face) => face.map((index) => vertices[index]))
            .filter((points) => points.every((point) => point[2] > 0))
            .flatMap(([first, ...rest]) =>
                rest.slice(1).map((point, index) => [first, rest[index], point])
            )
    )
}

/**
 * Collects the flat triangles of the 3D view as seen from above.
 * @param {object} source Pad.
 * @param {'top' | 'bottom'} side Board face.
 * @returns {number[][][]}
 */
function viewTriangles(source, side) {
    const group = PcbScene3dCopperFactory.buildGroup(
        THREE,
        { pads: [source] },
        32,
        -32,
        (x, y) => ({ x, y })
    )
    const triangles = []
    group.updateMatrixWorld(true)
    group.traverse((node) => {
        if (!node.geometry) return
        const { position } = (
            node.geometry.index ? node.geometry.toNonIndexed() : node.geometry
        ).attributes
        for (let index = 0; index < position.count; index += 3) {
            const points = [0, 1, 2].map((offset) =>
                new THREE.Vector3()
                    .fromBufferAttribute(position, index + offset)
                    .applyMatrix4(node.matrixWorld)
                    .toArray()
            )
            if (points.every((point) => point[2] > 0 === (side === 'top'))) {
                triangles.push(points)
            }
        }
    })
    return triangles
}

/**
 * Resolves the area of triangles in the board plane.
 * @param {number[][][]} triangles Triangles.
 * @returns {number}
 */
function area(triangles) {
    return triangles.reduce(
        (sum, [[ax, ay], [bx, by], [cx, cy]]) =>
            sum + Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2,
        0
    )
}

/**
 * Returns true when a triangle covers a point of the board.
 * @param {number[][][]} triangles Triangles.
 * @param {number} x Board X.
 * @param {number} y Board Y.
 * @returns {boolean}
 */
function covers(triangles, x, y) {
    return triangles.some((points) => {
        const turns = points.map(([ax, ay], index) => {
            const [bx, by] = points[(index + 1) % 3]
            return (bx - ax) * (y - ay) - (by - ay) * (x - ax)
        })
        return (
            area([points]) > 0.001 &&
            (turns.every((turn) => turn >= 0) ||
                turns.every((turn) => turn <= 0))
        )
    })
}

/**
 * Draws triangles into a grid with one cell per mil around the pad.
 * @param {number[][][]} triangles Triangles.
 * @returns {Uint8Array}
 */
function draw(triangles) {
    const cells = new Uint8Array(GRID_SIZE ** 2)
    for (const triangle of triangles) {
        const points = triangle.map(([x, y]) => [
            x - PLACE.x + GRID_SIZE / 2,
            y - PLACE.y + GRID_SIZE / 2
        ])
        const rows = points.map(([, y]) => y)
        for (
            let row = Math.floor(Math.min(...rows));
            row <= Math.max(...rows);
            row += 1
        ) {
            const middle = row + 0.5
            const crossings = points.flatMap(([ax, ay], index) => {
                const [bx, by] = points[(index + 1) % 3]
                return ay <= middle === by <= middle
                    ? []
                    : [ax + ((middle - ay) / (by - ay)) * (bx - ax)]
            })
            if (crossings.length < 2) continue
            cells.fill(
                1,
                row * GRID_SIZE + Math.ceil(Math.min(...crossings) - 0.5),
                row * GRID_SIZE + Math.floor(Math.max(...crossings) - 0.5) + 1
            )
        }
    }
    return cells
}

/**
 * Counts the cells where one shape has copper and the other has none around
 * the same place. Both draw curves in straight pieces, so edges may differ a
 * little.
 * @param {number[][][]} first First shape.
 * @param {number[][][]} second Second shape.
 * @returns {number}
 */
function differences(first, second) {
    const grids = [draw(first), draw(second)]
    const near = [-1, 0, 1].flatMap((row) =>
        [-1, 0, 1].map((column) => row * GRID_SIZE + column)
    )
    return grids[0].reduce((count, _, cell) => {
        const [a, b] = grids.map((grid) =>
            near.map((step) => grid[cell + step])
        )
        const differs =
            (a.every((value) => value === 1) && !b.includes(1)) ||
            (b.every((value) => value === 1) && !a.includes(1))
        return count + (differs ? 1 : 0)
    }, 0)
}

/**
 * Resolves the area of a rectangle with round corners.
 * @param {number} width Width.
 * @param {number} height Height.
 * @param {number} radius Corner radius.
 * @returns {number}
 */
function roundedArea(width, height, radius) {
    return width * height - (4 - Math.PI) * radius ** 2
}

const SHAPES = {
    'round corners': pad(120, 60, rounded(25)),
    'round corners, turned': pad(120, 60, { ...rounded(25), rotation: 30 }),
    oval: pad(140, 60, rounded(50)),
    'oval of an Altium pad': pad(140, 60, { shapeTop: 1, shapeBottom: 1 }),
    circle: pad(80, 80, { shapeTop: 1, shapeBottom: 1 }),
    rectangle: pad(120, 60, { rotation: -20 }),
    'different faces': pad(120, 60, {
        ...rounded(50, 10),
        sizeBottomX: 80,
        sizeBottomY: 100,
        rotation: 15
    }),
    'copper beside its middle': pad(120, 60, {
        ...rounded(30),
        rotation: 40,
        offsetTopX: 25,
        offsetTopY: 10,
        offsetBottomX: -15,
        offsetBottomY: 5,
        holeDiameter: 20
    }),
    'round pad with a drill beside its middle': pad(100, 100, {
        ...rounded(50),
        holeDiameter: 40,
        holeOffsetX: 20
    }),
    'turned pad with a drill beside its middle': pad(150, 80, {
        ...rounded(25),
        rotation: 90,
        holeDiameter: 30,
        holeOffsetX: 10,
        holeOffsetY: 40
    }),
    'slot in an oval': pad(150, 80, {
        ...rounded(50),
        rotation: 30,
        holeDiameter: 30,
        holeShape: 2,
        holeSlotLength: 70,
        holeRotation: 75
    }),
    'drill over the edge': pad(100, 60, {
        ...rounded(25),
        holeDiameter: 40,
        holeOffsetX: 50
    }),
    'own outline beside its middle': pad(80, 80, {
        rotation: 30,
        offsetTopX: 20,
        offsetBottomX: 20,
        outlineRegions: [
            [
                [
                    [-40, -40],
                    [40, -40],
                    [40, 0],
                    [0, 40],
                    [-40, 40]
                ]
            ]
        ]
    })
}

for (const [name, source] of Object.entries(SHAPES)) {
    test(`exported pads have the copper of the 3D view: ${name}`, () => {
        for (const side of SIDES) {
            const exported = exportedTriangles(exportedBodies(source, side))
            const viewed = viewTriangles(source, side)

            assert.ok(exported.length, side)
            assert.ok(viewed.length, side)
            assert.equal(differences(exported, viewed), 0, side)
        }
    })
}

test('exported pads have the corner radius of their face', () => {
    const source = pad(120, 60, rounded(50, 25))

    for (const [side, radius] of /** @type {const} */ ([
        ['top', 30],
        ['bottom', 15]
    ])) {
        const copper = area(exportedTriangles(exportedBodies(source, side)))
        const expected = roundedArea(120, 60, radius)
        assert.ok(Math.abs(copper - expected) < expected * 0.005, side)
    }
})

test('exported pads stay sharp when their round corners are switched off', () => {
    const [body] = exportedBodies(
        pad(120, 60, { ...rounded(25), hasRoundedRect: false }),
        'top'
    )

    assert.equal(body.vertices.length, 8)
    assert.equal(body.faces.length, 6)
})

test('a drill stays in place when the copper of a face lies beside it', () => {
    const triangles = exportedTriangles(
        exportedBodies(
            pad(120, 60, { offsetTopX: 30, rotation: 90, holeDiameter: 20 }),
            'top'
        )
    )

    assert.equal(covers(triangles, PLACE.x, PLACE.y), false)
    assert.equal(covers(triangles, PLACE.x, PLACE.y + 30), true)
    assert.equal(covers(triangles, PLACE.x, PLACE.y + 85), true)
    assert.equal(covers(triangles, PLACE.x, PLACE.y - 35), false)
})

test('pads as large as their drill are exported without copper', () => {
    for (const source of [
        pad(60, 60, { shapeTop: 1, shapeBottom: 1, holeDiameter: 60 }),
        pad(100, 40, {
            ...rounded(50),
            rotation: 30,
            holeDiameter: 40,
            holeSlotLength: 100,
            holeShape: 2
        }),
        pad(80, 40, {
            rotation: 30,
            holeDiameter: 40,
            holeWidth: 80,
            holeHeight: 40,
            holeShape: 1
        })
    ]) {
        for (const side of SIDES) {
            assert.deepEqual(exportedBodies(source, side), [])
        }
    }
})

test('a drill that parts a pad leaves one closed body per piece', () => {
    const bodies = exportedBodies(
        pad(100, 60, {
            ...rounded(25),
            holeDiameter: 20,
            holeSlotLength: 120,
            holeRotation: 90
        }),
        'top'
    )

    assert.deepEqual(
        bodies.map((body) => body.name),
        ['pad-island-1', 'pad-island-2']
    )
    for (const { faces } of bodies) {
        const edges = new Map()
        for (const face of faces) {
            face.forEach((from, index) => {
                const to = face[(index + 1) % face.length]
                const key = Math.min(from, to) + '-' + Math.max(from, to)
                edges.set(key, (edges.get(key) || 0) + (from < to ? 1 : -1))
            })
        }
        assert.ok([...edges.values()].every((count) => count === 0))
    }
})

test('small corners get fewer points than large ones', () => {
    const [small, large] = [
        pad(20, 12, rounded(25)),
        pad(400, 300, rounded(25))
    ]
        .flatMap((source) => exportedBodies(source, 'top'))
        .map((body) => body.vertices.length)

    assert.ok(small < large)
    assert.ok(small <= 32)
    assert.ok(large <= 72)
})

test('round corners of CircuitJSON pads reach the export', () => {
    const { pads } = PcbScene3dCircuitJsonAdapter.build([
        {
            type: 'pcb_board',
            pcb_board_id: 'board',
            center: { x: 0, y: 0 },
            width: 30,
            height: 20,
            thickness: 1.6
        },
        ...SIDES.map((layer, index) => ({
            type: 'pcb_smtpad',
            pcb_smtpad_id: layer,
            shape: 'rect',
            x: index * 5,
            y: 2,
            width: 2.54,
            height: 1.27,
            rect_border_radius: 0.254,
            layer
        }))
    ]).detail

    SIDES.forEach((side, index) => {
        const other = SIDES[1 - index]
        const copper = area(
            exportedTriangles(exportedBodies(pads[index], side))
        )
        const expected = roundedArea(100, 50, 10)
        assert.ok(Math.abs(copper - expected) < expected * 0.005, side)
        assert.deepEqual(exportedBodies(pads[index], other), [], other)
    })
})
