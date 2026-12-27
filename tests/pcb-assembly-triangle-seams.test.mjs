import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbAssemblyMeshUtils } from '../src/PcbAssemblyMeshUtils.mjs'
import { PcbAssemblyTriangleSeams } from '../src/PcbAssemblyTriangleSeams.mjs'
import { ExportedBoardFixtures } from './helpers/ExportedBoardFixtures.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

/**
 * Builds a plate with holes in even rows and columns, 50 mil apart.
 * @param {number} columns Number of columns.
 * @param {number} rows Number of rows.
 * @param {(x: number, y: number) => { x: number, y: number }[]} holeAt Builds a hole.
 * @returns {{ vertices: number[][], faces: number[][] }}
 */
function plate(columns, rows, holeAt) {
    const pairs = (ring) => ring.map(({ x, y }) => [x, y])
    return PcbAssemblyMeshUtils.prismWithHoles(
        'plate',
        pairs(PolygonFixtures.rectangle(-25, -25, columns * 50, rows * 50)),
        Array.from({ length: columns * rows }, (_, index) =>
            pairs(
                holeAt((index % columns) * 50, Math.floor(index / columns) * 50)
            )
        ),
        0,
        10
    )
}

/**
 * Returns the size of the upper face of a body.
 * @param {{ vertices: number[][], faces: number[][] }} mesh Body.
 * @returns {number}
 */
function upperSize({ vertices, faces }) {
    const positions = faces
        .map((face) => face.map((index) => vertices[index]))
        .filter((corners) => corners.every(([, , z]) => z === 5))
        .flat(2)
    return PolygonFixtures.triangleArea(positions)
}

test('Plates with holes in a row are closed bodies', () => {
    const shapes = {
        square: (x, y) => PolygonFixtures.rectangle(x - 8, y - 8, x + 8, y + 8),
        round: (x, y) => PolygonFixtures.circle(x, y, 8, 24),
        // Two corners of these lie on one line with those of their neighbors.
        roof: (x, y) =>
            PolygonFixtures.ring(x - 8, y, x + 8, y, x + 4, y + 9, x - 4, y + 9)
    }

    for (const [name, holeAt] of Object.entries(shapes)) {
        for (const [columns, rows] of [
            [2, 1],
            [1, 4],
            [7, 5]
        ]) {
            const mesh = plate(columns, rows, holeAt)
            const label = name + ' ' + columns + ' x ' + rows
            const expected =
                (columns * 50 + 25) * (rows * 50 + 25) -
                columns * rows * PolygonFixtures.area(holeAt(0, 0))

            assert.equal(ExportedBoardFixtures.openEdges(mesh), 0, label)
            assert.ok(Math.abs(upperSize(mesh) - expected) < 1e-6, label)
        }
    }
})

test('A triangle takes in all points on its edges', () => {
    const points = [
        [0, 0],
        [20, 0],
        [40, 0],
        [60, 0],
        [60, 60],
        [0, 60]
    ]

    assert.deepEqual(
        PcbAssemblyTriangleSeams.close([0, 3, 4, 0, 4, 5], points, [0]),
        [0, 1, 4, 0, 4, 5, 1, 2, 4, 2, 3, 4]
    )
})

test('Triangles without open edges stay the same', () => {
    const points = [
        [0, 0],
        [60, 0],
        [60, 60],
        [0, 60]
    ]
    const triangles = [0, 1, 2, 0, 2, 3]

    assert.equal(
        PcbAssemblyTriangleSeams.close(triangles, points, [0]),
        triangles
    )
})
