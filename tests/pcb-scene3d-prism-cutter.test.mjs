import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dCopperOcclusionPlanes } from '../src/PcbScene3dCopperOcclusionPlanes.mjs'
import { PcbScene3dPrismCutter } from '../src/PcbScene3dPrismCutter.mjs'
import { PcbScene3dTriangleBuffer } from '../src/PcbScene3dTriangleBuffer.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const { circle, coverCount, rectangle, ring, triangleArea } = PolygonFixtures

/**
 * Lists the coordinates of two triangles that fill a flat rectangle.
 * @param {number} left Left side.
 * @param {number} low Lower side.
 * @param {number} right Right side.
 * @param {number} high Upper side.
 * @param {number} [z] Height.
 * @returns {number[]}
 */
function plate(left, low, right, high, z = 0) {
    return [
        ...[left, low, z, right, low, z, right, high, z],
        ...[left, low, z, right, high, z, left, high, z]
    ]
}

/**
 * Lists the coordinates of an upright wall that is ten high.
 * @param {number} startX Start.
 * @param {number} startY Start.
 * @param {number} endX End.
 * @param {number} endY End.
 * @returns {number[]}
 */
function wall(startX, startY, endX, endY) {
    return [
        ...[startX, startY, 0, endX, endY, 0, endX, endY, 10],
        ...[startX, startY, 0, endX, endY, 10, startX, startY, 10]
    ]
}

/**
 * Computes the area of triangles in space.
 * @param {ArrayLike<number>} positions Coordinates, nine per triangle.
 * @returns {number}
 */
function spaceArea(positions) {
    const corners = [0, 1, 2].map(() => new THREE.Vector3())
    let area = 0
    for (let index = 0; index + 8 < positions.length; index += 9) {
        corners.forEach((corner, place) =>
            corner.fromArray(positions, index + place * 3)
        )
        area += new THREE.Triangle(...corners).getArea()
    }
    return area
}

/**
 * Resolves the smallest and the largest number of every third coordinate.
 * @param {ArrayLike<number>} positions Coordinates.
 * @param {number} offset Zero for X, one for Y, two for Z.
 * @returns {number[]}
 */
function extent(positions, offset) {
    const values = [...positions].filter((_, index) => index % 3 === offset)
    return [Math.min(...values), Math.max(...values)]
}

/**
 * Asserts that numbers are almost the same.
 * @param {number | number[]} actual Numbers.
 * @param {number | number[]} expected Numbers.
 * @param {number} [tolerance] Allowed difference.
 * @returns {void}
 */
function assertClose(actual, expected, tolerance = 0.01) {
    const others = [expected].flat()
    assert.ok(
        [actual]
            .flat()
            .every(
                (value, index) => Math.abs(value - others[index]) <= tolerance
            ),
        actual + ' instead of ' + expected
    )
}

test('a prism can return both sides of a cut along exact aperture edges', () => {
    const polygon = circle(20, 20, 10, 8)
    const cutter = new PcbScene3dPrismCutter([polygon], {
        exactContourCount: 1
    })
    const inside = new PcbScene3dTriangleBuffer()
    const outside = cutter.cut(plate(0, 0, 40, 40), inside)
    const apertureArea = PolygonFixtures.area(polygon)
    assertClose(triangleArea(inside.values), apertureArea)
    assertClose(triangleArea(outside), 1600 - apertureArea)

    inside.clear()
    const remainder = cutter.cut(wall(0, 20, 40, 20), inside)
    assertClose(spaceArea(inside.values), 200)
    assertClose(spaceArea(remainder), 200)
})

test('prism cutter returns lists that no prism touches as they are', () => {
    const cutter = new PcbScene3dPrismCutter([rectangle(200, 200, 220, 220)])
    const positions = new Float32Array(plate(0, 0, 100, 100))
    assert.equal(cutter.remaining(positions), positions)
    assert.equal(cutter.cut(positions), null)

    // The bounds overlap, but the triangle and the prism do not.
    const triangle = [0, 0, 0, 300, 0, 0, 0, 300, 0]
    assert.equal(cutter.remaining(triangle), triangle)
    // A common border takes nothing away.
    const neighbor = plate(100, 200, 200, 220)
    assert.equal(cutter.remaining(neighbor), neighbor)
})

test('prism cutter works without any prisms or triangles', () => {
    const positions = plate(0, 0, 100, 100)
    for (const cutouts of [
        undefined,
        null,
        [],
        [[]],
        [null],
        [ring(5, 5, 10, 10)],
        [ring(5, 5, 10, 5, 20, 5)]
    ]) {
        const cutter = new PcbScene3dPrismCutter(cutouts)
        assert.equal(cutter.remaining(positions), positions)
    }
    const cutter = new PcbScene3dPrismCutter([rectangle(0, 0, 9, 9)])
    assert.equal(cutter.cut([]), null)
    assert.equal(cutter.cut([1, 2, 3]), null)
})

test('prism cutter takes prisms out exactly', () => {
    const cutter = new PcbScene3dPrismCutter([
        rectangle(20, 30, 50, 60),
        circle(80, 80, 10, 48)
    ])
    const remaining = cutter.cut(plate(0, 0, 100, 100, 3))
    // Round prisms reach up to the tangents of their circle.
    const round = 48 * 100 * Math.tan(Math.PI / 48)
    assert.ok(remaining instanceof Float32Array)
    assertClose(triangleArea(remaining), 10000 - 900 - round)
    assert.equal(coverCount(remaining, 35.3, 45.1), 0)
    assert.equal(coverCount(remaining, 80.1, 79.7), 0)
    assert.equal(coverCount(remaining, 60.3, 45.1), 1)
    assert.deepEqual(extent(remaining, 2), [3, 3])
})

test('prism cutter cuts prisms with very many corners', () => {
    const corners = 900
    const cutter = new PcbScene3dPrismCutter([circle(50, 50, 30, corners)])
    const remaining = cutter.cut(plate(0, 0, 100, 100))
    const round = corners * 900 * Math.tan(Math.PI / corners)
    assertClose(triangleArea(remaining), 10000 - round)
    assert.equal(coverCount(remaining, 50.3, 78.9), 0)
    assert.equal(coverCount(remaining, 50.3, 81.1), 1)
})

test('prism cutters that work in turn do not disturb each other', () => {
    const positions = plate(0, 0, 100, 100)
    const cutouts = [
        [rectangle(20, 30, 50, 60), rectangle(40, 10, 60, 90)],
        [circle(70, 60, 25, 40)]
    ]
    const options = [undefined, { overlap: 0.5 }]
    const expected = cutouts.map((list, index) =>
        Array.from(
            new PcbScene3dPrismCutter(list, options[index]).cut(positions)
        )
    )
    const cutters = cutouts.map(
        (list, index) => new PcbScene3dPrismCutter(list, options[index])
    )
    const first = cutters.map((cutter) => cutter.cut(positions))
    const second = cutters.map((cutter) => cutter.cut(positions))

    for (const results of [first, second]) {
        assert.deepEqual(
            results.map((result) => Array.from(result)),
            expected
        )
    }
})

test('prism cutter leaves nothing of a covered triangle', () => {
    const cutter = new PcbScene3dPrismCutter([rectangle(0, 0, 100, 100)])
    assert.equal(cutter.cut(plate(10, 10, 90, 90)).length, 0)
    assert.equal(cutter.cut(plate(0, 0, 100, 100)).length, 0)
})

test('prism cutter covers every other point once around many prisms', () => {
    for (let seed = 1; seed <= 12; seed += 1) {
        const random = PolygonFixtures.random(seed)
        const cutouts = Array.from({ length: 14 }, (_, index) => {
            const x = random() * 100
            const y = random() * 100
            const size = 4 + random() * 14
            const third = size / 3
            const kinds = [
                circle(x, y, size / 2, 24),
                rectangle(x, y, x + size, y + third),
                ring(
                    ...[x, y, x + size, y, x + size, y + third],
                    ...[x + third, y + third, x + third, y + size, x, y + size]
                )
            ]
            return kinds[index % 3]
        })
        const cutter = new PcbScene3dPrismCutter(cutouts)
        const remaining = cutter.remaining(plate(0, 0, 100, 100))
        for (let count = 0; count < 200; count += 1) {
            const x = random() * 100
            const y = random() * 100
            const isNearBorder = cutouts.some(
                (cutout) => PolygonFixtures.borderDistance(x, y, cutout) < 0.2
            )
            if (isNearBorder) continue

            const isCutOut = cutouts.some((cutout) =>
                PolygonFixtures.isInside(x, y, cutout)
            )
            assert.equal(coverCount(remaining, x, y), isCutOut ? 0 : 1)
        }
    }
})

test('prism cutter cuts upright walls, also those on the border of a prism', () => {
    const cutter = new PcbScene3dPrismCutter([rectangle(20, 0, 50, 30)])
    const across = cutter.cut(wall(0, 10, 100, 10))
    assertClose(spaceArea(across), 700)
    assertClose(extent(across, 2), [0, 10])

    const alongBorder = cutter.cut(wall(0, 30, 100, 30))
    assertClose(spaceArea(alongBorder), 700)
    assert.equal(cutter.cut(wall(50, 5, 50, 25)).length, 0)
    assert.equal(cutter.cut(wall(50.1, 5, 50.1, 25)), null)

    // Beside a circle nothing gets lost.
    const drill = new PcbScene3dPrismCutter([circle(0, 0, 10, 32)])
    const beside = wall(-40, 10.01, 40, 10.01)
    assert.equal(drill.remaining(beside), beside)
    const through = drill.cut(wall(-40, 0, 40, 0))
    assertClose(spaceArea(through), 600)
})

test('prism cutter splits long triangles near a prism only', () => {
    // Beside the drill the triangle has to stay in few pieces.
    const triangle = [0, 0, 0, 5000, 0, 0, 0, 3000, 0]
    const drills = [0, 1, 2].map((index) =>
        circle(400 + index * 900, 300 + index * 200, 20, 48)
    )
    const remaining = new PcbScene3dPrismCutter(drills).cut(triangle)
    const round = 48 * 400 * Math.tan(Math.PI / 48)
    assertClose(triangleArea(remaining), 7500000 - 3 * round, 2)
    assert.ok(remaining.length / 9 < 500, remaining.length / 9 + ' triangles')
})

test('prism cutter copies everything away from the prisms unchanged', () => {
    const plates = Array.from({ length: 300 }, (_, index) =>
        plate(index * 10, 0, index * 10 + 9, 9, index)
    )
    const positions = [...plates.flat(), 1, 2, 3, 4]
    const cutter = new PcbScene3dPrismCutter([rectangle(1503, 3, 1506, 6)])
    const expected = [
        ...plates.slice(0, 150).flat(),
        ...plates.slice(151).flat()
    ]
    for (const list of [positions, new Float32Array(positions)]) {
        const remaining = [...cutter.cut(list)]
        const cutLength = remaining.length - expected.length
        assertClose(
            triangleArea(remaining.slice(150 * 18, 150 * 18 + cutLength)),
            72
        )
        remaining.splice(150 * 18, cutLength)
        assert.deepEqual(remaining, expected)
    }
})

test('prism cutter lets pieces reach over their borders when asked to', () => {
    const cutouts = [rectangle(20, 30, 50, 60)]
    const exact = new PcbScene3dPrismCutter(cutouts)
    const wide = new PcbScene3dPrismCutter(cutouts, { overlap: 0.5 })
    const positions = plate(0, 0, 100, 100)
    assert.equal(coverCount(exact.cut(positions), 20.3, 45.1), 0)
    const remaining = wide.cut(positions)
    // The hole becomes smaller by this distance.
    assert.ok(coverCount(remaining, 20.3, 45.1) > 0)
    assert.equal(coverCount(remaining, 20.7, 45.1), 0)
    assert.equal(coverCount(remaining, 35, 45), 0)
    // Slanted corners reach a little farther, but never four times as far.
    for (const [low, high] of [extent(remaining, 0), extent(remaining, 1)]) {
        assert.ok(low <= -0.5 && low > -2, String(low))
        assert.ok(high >= 100.5 && high < 102, String(high))
    }
    assert.deepEqual(extent(remaining, 2), [0, 0])

    const apart = plate(200, 0, 300, 100)
    assert.equal(wide.remaining(apart), apart)
})

test('prism cutter widens walls upright and keeps sharp corners short', () => {
    const cutter = new PcbScene3dPrismCutter([rectangle(20, 0, 50, 30)], {
        overlap: 0.5
    })
    const upright = cutter.cut(wall(0, 10, 100, 10))
    const [low, high] = extent(upright, 2)
    assert.deepEqual(extent(upright, 1), [10, 10])
    assert.ok(low <= -0.5 && low > -2, String(low))
    assert.ok(high >= 10.5 && high < 12, String(high))

    // The point of this needle would otherwise reach out by almost 150 mil.
    const needle = cutter.cut([10, 15, 0, 300, 14, 0, 300, 16, 0])
    const [left] = extent(needle, 0)
    assert.ok(left >= 8 && left < 9, String(left))
})

test('prism cutter stays fast with many triangles and prisms', () => {
    const plates = Array.from({ length: 40000 }, (_, index) => {
        const x = (index % 200) * 10
        const y = Math.floor(index / 200) * 10
        return plate(x, y, x + 10, y + 10)
    })
    const drills = Array.from({ length: 10000 }, (_, index) =>
        circle((index % 100) * 20, Math.floor(index / 100) * 20, 3, 24)
    )
    const positions = new Float32Array(plates.flat())
    const start = performance.now()
    const remaining = new PcbScene3dPrismCutter(drills).cut(positions)
    const elapsed = performance.now() - start
    assert.ok(remaining.length > positions.length)
    assert.ok(elapsed < 8000, 'took ' + Math.round(elapsed) + ' ms')
})

test('prisms know the planes of their edges as numbers', () => {
    const { PLANE_LENGTH } = PcbScene3dCopperOcclusionPlanes
    const [{ planes, bounds }, ...others] =
        PcbScene3dCopperOcclusionPlanes.prepare([
            rectangle(10, 20, 50, 80),
            // Notched outlines fall into triangles, lines into nothing.
            ring(0, 0, 9, 0, 9, 3, 3, 3, 3, 9, 0, 9),
            ring(0, 0, 5, 0, 9, 0)
        ])

    assert.deepEqual(bounds, { minX: 10, minY: 20, maxX: 50, maxY: 80 })
    assert.equal(planes.length, 4 * PLANE_LENGTH)
    const edges = []
    for (let plane = 0; plane < planes.length; plane += PLANE_LENGTH) {
        const [x, y, offset, from, to] = planes.subarray(plane)
        assert.equal(Math.hypot(x, y), 1)
        edges.push([Math.abs(x * 30 + y * 50 - offset), to - from])
    }
    assert.deepEqual(edges, [
        [30, 40],
        [20, 60],
        [30, 40],
        [20, 60]
    ])
    assert.deepEqual(
        others.map((prism) => prism.planes.length / PLANE_LENGTH),
        [3, 3, 3, 3]
    )
})
