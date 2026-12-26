import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dShapeGeometryFactory } from '../src/PcbScene3dShapeGeometryFactory.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const OPTIONS = { depth: 62, bevelEnabled: false, curveSegments: 12 }

/**
 * Builds the outline of a board with round corners.
 * @param {number} width Width.
 * @param {number} height Height.
 * @returns {any}
 */
function roundedOutline(width, height) {
    const corner = 25
    const shape = new THREE.Shape()
    shape.moveTo(corner, 0)
    shape.lineTo(width - corner, 0)
    shape.absarc(width - corner, corner, corner, -Math.PI / 2, 0, false)
    shape.lineTo(width, height - corner)
    shape.absarc(width - corner, height - corner, corner, 0, Math.PI / 2, false)
    shape.lineTo(corner, height)
    shape.absarc(corner, height - corner, corner, Math.PI / 2, Math.PI, false)
    shape.lineTo(0, corner)
    shape.absarc(corner, corner, corner, Math.PI, Math.PI * 1.5, false)
    return shape
}

/**
 * Builds a path along points.
 * @param {{ x: number, y: number }[]} points Points.
 * @param {boolean} isClosed Whether the first point ends the path as well.
 * @param {any} [path] Path to draw.
 * @returns {any}
 */
function polygonPath(points, isClosed, path = new THREE.Path()) {
    path.setFromPoints(points)
    if (isClosed) path.closePath()
    return path
}

/**
 * Adds round drills, slots, and windows of different directions to a shape.
 * @param {any} shape Shape of at least 1000 by 800 mil.
 * @returns {any} The shape.
 */
function withHoles(shape) {
    for (let index = 0; index < 48; index += 1) {
        const x = 80 + 110 * (index % 8)
        const y = 80 + 120 * Math.floor(index / 8)
        const path = new THREE.Path()
        if (index % 6 === 0) {
            path.moveTo(x - 20, y - 10)
            path.lineTo(x + 20, y - 10)
            path.absarc(x + 20, y, 10, -Math.PI / 2, Math.PI / 2, false)
            path.lineTo(x - 20, y + 10)
            path.absarc(x - 20, y, 10, Math.PI / 2, Math.PI * 1.5, false)
        } else if (index % 6 === 1) {
            const window = PolygonFixtures.rectangle(x - 9, y - 7, x + 9, y + 7)
            polygonPath(index % 4 ? window : window.reverse(), index > 9, path)
        } else {
            path.absarc(x, y, 6 + (index % 5), 0, Math.PI * 2, index % 2 === 0)
        }
        shape.holes.push(path)
    }
    return shape
}

/**
 * Compares two geometries buffer by buffer.
 * @param {any} actual Geometry.
 * @param {any} expected Geometry of three.js.
 * @returns {void}
 */
function assertSameGeometry(actual, expected) {
    const { index: actualIndex, attributes: actualAttributes } = actual
    const { index, attributes } = expected
    assert.equal(actual.type, expected.type)
    assert.deepEqual(actual.groups, expected.groups)
    assert.deepEqual(
        Object.keys(actualAttributes).sort(),
        Object.keys(attributes).sort()
    )
    for (const [name, attribute] of Object.entries({ ...attributes, index })) {
        const other = name === 'index' ? actualIndex : actualAttributes[name]
        assert.equal(other?.itemSize, attribute?.itemSize, name)
        assert.deepEqual(other?.array, attribute?.array, name)
    }
}

test('shape geometries with many holes have the buffers of three.js', () => {
    const board = withHoles(roundedOutline(1000, 800))
    const panel = withHoles(
        polygonPath(
            PolygonFixtures.rectangle(0, 0, 1000, 800),
            true,
            new THREE.Shape()
        )
    )
    const turned = withHoles(
        polygonPath(
            PolygonFixtures.rectangle(0, 0, 1000, 800).reverse(),
            false,
            new THREE.Shape()
        )
    )
    for (const shape of [board, panel, turned]) {
        for (const curveSegments of [4, 12]) {
            for (const depth of [62, 0, 31.5]) {
                const options = { ...OPTIONS, curveSegments, depth }
                assertSameGeometry(
                    PcbScene3dShapeGeometryFactory.extrude(
                        THREE,
                        shape,
                        options
                    ),
                    new THREE.ExtrudeGeometry(shape, options)
                )
            }
            assertSameGeometry(
                PcbScene3dShapeGeometryFactory.flat(
                    THREE,
                    shape,
                    curveSegments
                ),
                new THREE.ShapeGeometry(shape, curveSegments)
            )
        }
    }
})

test('a ray inside a clockwise drill meets its wall on a clockwise board', () => {
    // Cast from inside the first drill, short of the next one.
    const ray = new THREE.Raycaster(
        new THREE.Vector3(100, 103, 10),
        new THREE.Vector3(1, 0, 0),
        0,
        25
    )
    for (const columns of [3, 4]) {
        const { outline, drills } = PolygonFixtures.drillGrid(columns, 4)
        const shape = polygonPath(outline.reverse(), true, new THREE.Shape())
        shape.holes = drills.map((drill) => polygonPath(drill.reverse(), true))
        const solid = PcbScene3dShapeGeometryFactory.extrude(
            THREE,
            shape,
            OPTIONS
        )
        const hits = ray.intersectObject(new THREE.Mesh(solid))
        assert.equal(hits.length, 1, drills.length + ' drills')
        assert.ok(hits[0].face.normal.x < 0)
    }
})

test('shape geometries merge repeated points like three.js', () => {
    const shape = withHoles(roundedOutline(1000, 800))
    const window = PolygonFixtures.rectangle(900, 700, 940, 740)
    const almost = window.map(({ x, y }) => ({ x: x + 1e-9, y }))
    shape.holes.push(
        polygonPath(
            window.flatMap((point, index) => [point, almost[index]]),
            true
        )
    )
    assertSameGeometry(
        PcbScene3dShapeGeometryFactory.extrude(THREE, shape, OPTIONS),
        new THREE.ExtrudeGeometry(shape, OPTIONS)
    )
    assertSameGeometry(
        PcbScene3dShapeGeometryFactory.flat(THREE, shape, 12),
        new THREE.ShapeGeometry(shape, 12)
    )
})

test('shape geometries with few holes come from three.js', () => {
    const shape = withHoles(roundedOutline(1000, 800))
    shape.holes.length = 15
    assert.ok(
        PcbScene3dShapeGeometryFactory.extrude(THREE, shape, OPTIONS) instanceof
            THREE.ExtrudeGeometry
    )
    assert.ok(
        PcbScene3dShapeGeometryFactory.flat(THREE, shape, 12) instanceof
            THREE.ShapeGeometry
    )
})

test('shape geometries of boards with thousands of drills are built quickly', () => {
    const { outline, drills } = PolygonFixtures.drillGrid(80, 50)
    const shape = polygonPath(outline, true, new THREE.Shape())
    shape.holes = drills.map((drill) => polygonPath(drill, true))
    const start = performance.now()
    const solid = PcbScene3dShapeGeometryFactory.extrude(THREE, shape, OPTIONS)
    const face = PcbScene3dShapeGeometryFactory.flat(THREE, shape, 12)
    const elapsed = performance.now() - start

    const triangles = 4 + 4000 * 12 + 2 * 4000 - 2
    assert.equal(face.index.count, triangles * 3)
    assert.ok(face.index.array instanceof Uint16Array)
    assert.equal(
        solid.attributes.position.count,
        triangles * 6 + (4 + 4000 * 12) * 6
    )
    assert.ok(elapsed < 4000, 'took ' + Math.round(elapsed) + ' ms')
})
