import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbAssemblyGeometryBuilder } from '../src/scene3d.mjs'

/**
 * Builds the points of a rectangle.
 * @param {number} left Left side.
 * @param {number} bottom Lower side.
 * @param {number} right Right side.
 * @param {number} top Upper side.
 * @returns {{ x: number, y: number }[]} Points without a repeated one.
 */
function rectangle(left, bottom, right, top) {
    return [
        { x: left, y: bottom },
        { x: right, y: bottom },
        { x: right, y: top },
        { x: left, y: top }
    ]
}

/**
 * Exports a board of 1000 by 500 mils.
 * @param {object} silkscreen Areas of both sides.
 * @returns {Promise<object[]>} Meshes of the silkscreen.
 */
async function silkscreenMeshes(silkscreen) {
    const { meshes } = await PcbAssemblyGeometryBuilder.build({
        board: {
            widthMil: 1000,
            heightMil: 500,
            thicknessMil: 62,
            minX: 0,
            minY: 0,
            centerX: 0,
            centerY: 0,
            segments: []
        },
        detail: { silkscreen }
    })
    return meshes.filter(({ name }) => name.startsWith('silkscreen-'))
}

/**
 * Returns the triangles of the upper side of a mesh.
 * @param {{ vertices: number[][], faces: number[][] }} mesh Mesh.
 * @returns {number[][][]} Triangles.
 */
function upperSide({ vertices, faces }) {
    const top = Math.max(...vertices.map(([, , z]) => z))
    return faces
        .map((face) => face.map((index) => vertices[index]))
        .filter((corners) => corners.every(([, , z]) => top - z < 1e-6))
        .flatMap((corners) =>
            corners
                .slice(2)
                .map((corner, index) => [
                    corners[0],
                    corners[index + 1],
                    corner
                ])
        )
}

/**
 * Returns the area of triangles.
 * @param {number[][][]} triangles Triangles.
 * @returns {number} Area in square mils.
 */
function areaOf(triangles) {
    return triangles.reduce(
        (sum, [[ax, ay], [bx, by], [cx, cy]]) =>
            sum + Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2,
        0
    )
}

test('Exported silkscreen areas keep their holes', async () => {
    const area = {
        points: rectangle(100, 100, 300, 200),
        holes: [rectangle(120, 120, 160, 180), rectangle(200, 130, 280, 170)]
    }
    // A closed outline repeats its first point.
    const closed = {
        points: [...area.points, area.points[0]],
        holes: area.holes.map((hole) => [...hole, hole[0]])
    }
    const meshes = await silkscreenMeshes({
        top: { fills: [area, { points: rectangle(400, 100, 500, 200) }] },
        bottom: { fills: [closed] }
    })

    assert.deepEqual(
        meshes.map(({ name }) => name),
        [
            'silkscreen-top-fill-1',
            'silkscreen-top-fill-2',
            'silkscreen-bottom-fill-1'
        ]
    )
    for (const [mesh, expected] of [
        [meshes[0], 20000 - 2400 - 3200],
        [meshes[1], 10000],
        [meshes[2], 20000 - 2400 - 3200]
    ]) {
        const area = areaOf(upperSide(mesh))
        assert.ok(Math.abs(area - expected) < 1e-3, `${mesh.name} ${area}`)
    }
})

test('Silkscreen areas that state two corners are exported', async () => {
    const [mesh, ...others] = await silkscreenMeshes({
        top: { fills: [{ x1: 100, y1: 100, x2: 250, y2: 140 }] }
    })

    assert.deepEqual(others, [])
    assert.ok(Math.abs(areaOf(upperSide(mesh)) - 6000) < 1e-3)
})
