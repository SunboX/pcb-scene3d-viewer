import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dPolygonOverlap } from '../src/PcbScene3dPolygonOverlap.mjs'
import { PcbScene3dShapeHoleGeometryCleaner } from '../src/PcbScene3dShapeHoleGeometryCleaner.mjs'
import { PcbScene3dShapeHoleMerger } from '../src/PcbScene3dShapeHoleMerger.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const { area, circle, drillGrid, rectangle, ring } = PolygonFixtures

/**
 * Builds a geometry of flat triangles.
 * @param {number[]} positions Coordinates, nine per triangle.
 * @param {number[]} [index] Vertex numbers, three per triangle.
 * @returns {any}
 */
function createGeometry(positions, index) {
    const geometry = new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.Float32BufferAttribute(positions, 3)
    )
    return index ? geometry.setIndex(index) : geometry
}

test('holes that touch each other in a row become a single one', () => {
    const [lone, other] = [circle(500, 500, 9, 16), rectangle(0, 300, 9, 309)]
    const chain = [
        rectangle(40, 0, 60, 10),
        rectangle(0, 0, 20, 10),
        // It connects the two before it.
        rectangle(20, 0, 41, 10)
    ]
    const merged = PcbScene3dShapeHoleMerger.mergeOverlapping([
        lone,
        chain[0],
        other,
        chain[1],
        chain[2]
    ])
    assert.equal(merged.length, 3)
    // Holes of their own stay as they are, and all keep their order.
    assert.equal(merged[0], lone)
    assert.equal(merged[2], other)
    assert.equal(Math.abs(area(merged[1])), 600)
})

test('holes with overlapping bounds are not merged unless they touch', () => {
    const triangles = [ring(0, 0, 100, 0, 0, 100), ring(99, 60, 99, 99, 60, 99)]
    assert.deepEqual(
        PcbScene3dShapeHoleMerger.mergeOverlapping(triangles),
        triangles
    )
    assert.deepEqual(PcbScene3dPolygonOverlap.filterOverlapping(triangles), [])
})

test('overlapping polygons are found on both sides and in their order', () => {
    const polygons = [
        rectangle(0, 0, 10, 10),
        rectangle(200, 0, 210, 10),
        rectangle(100, 0, 150, 50),
        // One lies inside of another one, and one only touches a corner.
        rectangle(110, 10, 120, 20),
        rectangle(10, 10, 20, 20)
    ]
    assert.deepEqual(PcbScene3dPolygonOverlap.filterOverlapping(polygons), [
        polygons[0],
        polygons[2],
        polygons[3],
        polygons[4]
    ])
})

test('polygons without usable points overlap nothing', () => {
    const polygons = [
        rectangle(0, 0, 10, 10),
        ring(NaN, 0, 5, 5, 0, 9),
        ring(1, 1, 2, 2),
        null
    ]
    assert.deepEqual(PcbScene3dPolygonOverlap.filterOverlapping(polygons), [])
    assert.deepEqual(
        PcbScene3dShapeHoleMerger.mergeOverlapping(polygons),
        polygons.slice(0, 2)
    )
})

test('holes that a face still covers are found in their order', () => {
    const holes = [
        circle(80, 20, 5, 12),
        circle(500, 20, 5, 12),
        circle(20, 5, 5, 12),
        ring(1, 1, 2, 2),
        circle(5, 90, 5, 12)
    ]
    const corners = [0, 0, 0, 100, 0, 0, 100, 100, 0]
    const find = (geometry) =>
        PcbScene3dShapeHoleGeometryCleaner.resolveCoveredHoleCenters(
            geometry,
            holes
        )
    const expected = [holes[0], holes[2]]
    assert.deepEqual(find(createGeometry(corners)), expected)
    assert.deepEqual(find(createGeometry(corners, [2, 0, 1])), expected)
    assert.deepEqual(find(createGeometry([])), [])
})

test('thousands of holes are compared quickly', () => {
    const { drills } = drillGrid(100, 60)
    const face = drills.flatMap(({ [0]: { x, y } }) => [
        ...[x, y, 0, x + 40, y, 0, x, y + 40, 0]
    ])
    const start = performance.now()
    assert.equal(
        PcbScene3dShapeHoleMerger.mergeOverlapping(drills).length,
        drills.length
    )
    assert.deepEqual(PcbScene3dPolygonOverlap.filterOverlapping(drills), [])
    assert.deepEqual(
        PcbScene3dShapeHoleGeometryCleaner.resolveCoveredHoleCenters(
            createGeometry(face),
            drills
        ),
        []
    )
    const elapsed = performance.now() - start
    assert.ok(elapsed < 3000, 'took ' + Math.round(elapsed) + ' ms')
})
