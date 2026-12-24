import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dFlatNormals } from '../src/PcbScene3dFlatNormals.mjs'
import { PcbScene3dTriangleBuffer } from '../src/PcbScene3dTriangleBuffer.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

/**
 * Builds a geometry of made-up separate triangles.
 * @param {number} count Number of triangles.
 * @returns {any}
 */
function createGeometry(count) {
    const random = PolygonFixtures.random(3)
    const positions = Array.from(
        { length: count * 9 },
        () => (random() - 0.5) * 10 ** Math.floor(random() * 5)
    )
    // Triangles without any area get no direction.
    positions.fill(7, 0, 9)
    return new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.Float32BufferAttribute(positions, 3)
    )
}

test('triangle buffer collects triangles, lists, and convex polygons', () => {
    const buffer = new PcbScene3dTriangleBuffer()
    assert.equal(buffer.length, 0)
    assert.equal(buffer.values.length, 0)

    buffer.appendTriangle(1, 2, 3, 4, 5, 6, 7, 8, 9)
    buffer.append([10, 11, 12])
    buffer.append(new Float32Array([0, 13, 14, 15, 0]), 1, 4)
    buffer.append([16, 17, 18, 19], 1, 3)
    buffer.append([20, 21], 2)
    assert.equal(buffer.length, 17)
    assert.deepEqual(
        [...buffer.values],
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18]
    )
})

test('triangle buffer splits convex polygons around their first corner', () => {
    const [a, b, c, d] = [
        [0, 0, 1],
        [4, 0, 2],
        [4, 4, 3],
        [0, 4, 4]
    ]
    const buffer = new PcbScene3dTriangleBuffer()
    buffer.appendFan([a, b, c, d].flat())
    assert.deepEqual([...buffer.values], [a, b, c, a, c, d].flat())

    buffer.appendFan([a, b].flat())
    buffer.appendFan([])
    assert.equal(buffer.length, 18)

    // One polygon among others in the same list.
    buffer.appendFan([d, a, b, c, d].flat(), 3, 12)
    assert.deepEqual([...buffer.values].slice(18), [a, b, c].flat())
})

test('triangle buffer grows without losing anything', () => {
    const buffer = new PcbScene3dTriangleBuffer(9)
    for (let index = 0; index < 5000; index += 1) {
        buffer.appendTriangle(index, 1, 2, 3, 4, 5, 6, 7, 8)
    }
    buffer.append(new Float32Array(100000).fill(5))
    assert.equal(buffer.length, 145000)
    assert.equal(buffer.values.length, 145000)
    assert.equal(buffer.values[4999 * 9], 4999)
    assert.equal(buffer.values[4999 * 9 + 8], 8)
    assert.equal(buffer.values[144999], 5)
})

test('normals of separate triangles equal those of three.js', () => {
    const geometry = createGeometry(2000)
    const expected = geometry.clone()
    expected.computeVertexNormals()
    PcbScene3dFlatNormals.compute(THREE, geometry)
    assert.deepEqual(
        geometry.attributes.normal.array,
        expected.attributes.normal.array
    )
    assert.deepEqual(
        [...geometry.attributes.normal.array.subarray(0, 9)],
        Array(9).fill(0)
    )
})

test('normals of all other geometries come from three.js', () => {
    const box = new THREE.BoxGeometry(3, 4, 5)
    const doubles = createGeometry(20)
    doubles.setAttribute(
        'position',
        new THREE.BufferAttribute(
            Float64Array.from(doubles.attributes.position.array),
            3
        )
    )
    for (const geometry of [box, doubles]) {
        const expected = geometry.clone()
        expected.computeVertexNormals()
        PcbScene3dFlatNormals.compute(THREE, geometry)
        assert.deepEqual(
            geometry.attributes.normal.array,
            expected.attributes.normal.array
        )
    }
    assert.doesNotThrow(() => {
        PcbScene3dFlatNormals.compute(THREE, null)
        PcbScene3dFlatNormals.compute(THREE, {})
    })
})
