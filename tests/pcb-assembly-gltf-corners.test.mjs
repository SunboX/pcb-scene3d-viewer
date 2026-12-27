import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbAssemblyGltfCorners } from '../src/PcbAssemblyGltfCorners.mjs'
import {
    PcbAssemblyGltfValidator,
    PcbAssemblyGltfWriter,
    PcbAssemblyMeshUtils
} from '../src/scene3d.mjs'
import { readAccessor, readTriangles } from './helpers/GltfFixtures.mjs'

const UP = [0, 0, 1]
const UNSIGNED_SHORT = 5123
const UNSIGNED_INT = 5125

/**
 * Builds a round plate.
 * @param {number} sides Number of its sides.
 * @returns {object}
 */
function roundPlate(sides) {
    const points = Array.from({ length: sides }, (_, index) => {
        const angle = (index / sides) * Math.PI * 2
        return [5000 * Math.cos(angle), 5000 * Math.sin(angle)]
    })
    return PcbAssemblyMeshUtils.prism('plate', points, 30, 60, [0.7, 0.4, 0.1])
}

/**
 * Writes a mesh and returns its only part.
 * @param {object} mesh Mesh.
 * @returns {{ gltf: object, part: object }}
 */
function write(mesh) {
    const [bytes, gltf] = ['glb', 'gltf'].map((format) =>
        PcbAssemblyGltfWriter.write({ meshes: [mesh], format })
    )
    assert.deepEqual(PcbAssemblyGltfValidator.validate(bytes), [])
    assert.equal(gltf.meshes[0].primitives.length, 1)
    return { gltf, part: gltf.meshes[0].primitives[0] }
}

test('Equal corners are kept once', () => {
    const corners = new PcbAssemblyGltfCorners()
    corners.add([1, 2, 3], UP)
    corners.add([1, 2, 4], UP)
    corners.add([1, 2, 3], UP)
    corners.add([1, 2, 3], [0, 1, 0])
    // Files hold no more digits than these.
    corners.add([1, 2 + 1e-9, 3], UP)

    assert.equal(corners.count, 3)
    assert.deepEqual(corners.indexes, [0, 1, 0, 2, 0])
    assert.deepEqual([...corners.positions], [1, 2, 3, 1, 2, 4, 1, 2, 3])
    assert.deepEqual([...corners.normals], [0, 0, 1, 0, 0, 1, 0, 1, 0])
    assert.equal(corners.textureCoordinates.length, 0)
    assert.equal(corners.colors.length, 0)
})

test('The sign of a zero does not tell corners apart', () => {
    const corners = new PcbAssemblyGltfCorners()
    corners.add([0, -0, -1e-60], [-0, 0, 1])
    corners.add([-0, 0, 0], UP)

    assert.deepEqual(corners.indexes, [0, 0])
    assert.ok([...corners.positions].every((value) => Object.is(value, 0)))
})

test('Corners with another color or place in the picture stay apart', () => {
    const corners = new PcbAssemblyGltfCorners({ textureSize: 2, colorSize: 4 })
    const [red, green] = [
        [1, 0, 0, 1],
        [0, 1, 0, 1]
    ]
    corners.add([1, 2, 3], UP, [0, 0.5], red)
    corners.add([1, 2, 3], UP, [0, 0.5], green)
    corners.add([1, 2, 3], UP, [1, 0.5], red)
    corners.add([1, 2, 3], UP, [0, 0.5], green)

    assert.deepEqual(corners.indexes, [0, 1, 2, 1])
    assert.deepEqual([...corners.textureCoordinates], [0, 0.5, 0, 0.5, 1, 0.5])
    assert.deepEqual([...corners.colors], [...red, ...green, ...red])
})

test('Any number of corners finds room', () => {
    const corners = new PcbAssemblyGltfCorners()
    const places = Array.from({ length: 5000 }, (_, index) => index % 1700)
    for (const place of places) corners.add([place / 8, -place, 7], UP)

    assert.equal(corners.count, 1700)
    assert.deepEqual(corners.indexes, places)
    assert.equal(corners.positions[1699 * 3 + 1], -1699)
})

test('Each flat face of a body in a file states its corners once', () => {
    const { gltf, part } = write(roundPlate(24))
    const triangles = readTriangles(gltf, part)
    const normals = readTriangles(gltf, part, 'NORMAL')

    // Two faces with 24 corners and 24 sides with four.
    assert.equal(readAccessor(gltf, part.attributes.POSITION).length, 144)
    assert.equal(gltf.accessors[part.indices].componentType, UNSIGNED_SHORT)
    assert.equal(triangles.length, 2 * 22 + 2 * 24)
    triangles.forEach(([first, second, third], index) => {
        const [u, v] = [second, third].map((corner) =>
            corner.map((value, axis) => value - first[axis])
        )
        const across = [
            u[1] * v[2] - u[2] * v[1],
            u[2] * v[0] - u[0] * v[2],
            u[0] * v[1] - u[1] * v[0]
        ]
        const length = Math.hypot(...across)
        for (const normal of normals[index]) {
            normal.forEach((value, axis) =>
                assert.ok(Math.abs(value - across[axis] / length) < 1e-4)
            )
        }
    })
})

test('Bodies with very many corners have larger indexes', () => {
    const { gltf, part } = write(roundPlate(12000))
    const corners = readAccessor(gltf, part.indices).map(([corner]) => corner)

    assert.equal(gltf.accessors[part.indices].componentType, UNSIGNED_INT)
    assert.equal(gltf.accessors[part.attributes.POSITION].count, 72000)
    assert.equal(
        corners.reduce((last, corner) => Math.max(last, corner)),
        71999
    )
})

test('Corners of a body keep their colors in a file', () => {
    const plate = roundPlate(6)
    const [low, high] = [
        [0, 0, 1, 1],
        [1, 0.5, 0, 1]
    ]
    const { gltf, part } = write({
        ...plate,
        vertexColors: plate.vertices.map(([, , z]) => (z > 30 ? high : low))
    })
    const places = readTriangles(gltf, part).flat()
    const colors = readTriangles(gltf, part, 'COLOR_0').flat()

    assert.equal(colors.length, 3 * (2 * 4 + 2 * 6))
    // Files have their height on `y`.
    const middle = 30 * 0.0000254
    colors.forEach((color, index) =>
        assert.deepEqual(color, places[index][1] > middle ? high : low)
    )
})
