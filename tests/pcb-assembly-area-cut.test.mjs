import assert from 'node:assert/strict'
import test from 'node:test'
import polygonClipping from 'polygon-clipping'

import { PcbAssemblyMeshUtils } from '../src/PcbAssemblyMeshUtils.mjs'
import { PcbAssemblyOpenings } from '../src/PcbAssemblyOpenings.mjs'
import { ExportedBoardFixtures } from './helpers/ExportedBoardFixtures.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

/** @typedef {{ outer: number[][], holes: number[][][] }} Area */

/**
 * Turns the points of a ring into pairs of coordinates.
 * @param {{ x: number, y: number }[]} ring Ring.
 * @returns {number[][]}
 */
function pairs(ring) {
    return ring.map(({ x, y }) => [x, y])
}

/**
 * Builds a rectangle that runs counterclockwise.
 * @param {number} left Left side.
 * @param {number} low Lower side.
 * @param {number} right Right side.
 * @param {number} high Upper side.
 * @returns {number[][]}
 */
function rectangle(left, low, right, high) {
    return pairs(PolygonFixtures.rectangle(left, low, right, high))
}

/**
 * Builds a round hole as boards have it.
 * @param {number} x X coordinate of its middle.
 * @param {number} y Y coordinate of its middle.
 * @param {number} radius Radius.
 * @returns {number[][]}
 */
function round(x, y, radius) {
    return pairs(PolygonFixtures.circle(x, y, radius, 24))
}

/**
 * Builds a square whose round hole hangs on a slit from its left side, as
 * sources write areas with holes.
 * @param {number} x X coordinate of the hole.
 * @returns {number[][]}
 */
function slitSquare(x) {
    const hole = round(x, 40, 15)
    return [
        ...rectangle(-20, -20, 100, 100),
        [-20, 40],
        // Around the hole clockwise, from its leftmost point back to it.
        ...Array.from({ length: 25 }, (_, step) => hole[(36 - step) % 24]),
        [-20, 40]
    ]
}

/**
 * Returns the size of areas without their holes.
 * @param {Area[]} areas Areas.
 * @returns {number}
 */
function sizeOf(areas) {
    const size = (ring) =>
        Math.abs(PolygonFixtures.area(ring.map(([x, y]) => ({ x, y }))))
    return areas.reduce(
        (sum, { outer, holes }) =>
            holes.reduce((rest, hole) => rest - size(hole), sum + size(outer)),
        0
    )
}

/**
 * Cuts holes out of areas with a general comparison of polygons.
 * @param {Area[]} areas Areas.
 * @param {number[][][]} holes Holes.
 * @returns {Area[] | null} Null where the comparison fails.
 */
function compared(areas, holes) {
    try {
        return polygonClipping
            .difference(
                areas.map((area) => [area.outer, ...area.holes]),
                ...holes.map((hole) => [hole])
            )
            .map(([outer, ...openings]) => ({ outer, holes: openings }))
    } catch {
        return null
    }
}

/**
 * Returns the size of all remainders that a cut may keep or drop at the edges of
 * holes.
 * @param {number[][][]} holes Holes.
 * @returns {number}
 */
function toleranceOf(holes) {
    return (
        0.6 +
        holes.reduce((sum, outer) => sum + sizeOf([{ outer, holes: [] }]), 0) *
            0.07
    )
}

/**
 * Counts the open edges of the bodies of areas.
 * @param {Area[]} areas Areas.
 * @returns {number}
 */
function openEdges(areas) {
    return PcbAssemblyMeshUtils.areaPrisms('area', areas, 0, 2).reduce(
        (sum, mesh) => sum + ExportedBoardFixtures.openEdges(mesh),
        0
    )
}

test('Areas at made-up places lose what a general comparison takes away', () => {
    const random = PolygonFixtures.random(11)
    const star = (x, y, radius, count) =>
        PolygonFixtures.star(random, radius, count).map((point) => [
            x + point.x,
            y + point.y
        ])
    const slot = (radius) => {
        const [x, y, angle, length] = [80, 80, 2 * Math.PI, 60].map(
            (range) => random() * range
        )
        return PcbAssemblyMeshUtils.capsulePoints(
            x,
            y,
            x + length * Math.cos(angle),
            y + length * Math.sin(angle),
            radius
        )
    }
    const shapes = [
        () => ({ outer: slot(2 + random() * 25), holes: [] }),
        () => ({ outer: star(40, 40, 60, 9), holes: [] }),
        () => ({
            outer: round(40, 40, 70),
            holes: [star(15, 40, 18, 7), round(65, 40, 15)]
        }),
        () => ({ outer: slitSquare(40 + random() * 10), holes: [] })
    ]
    const openings = [
        () => round(random() * 80, random() * 80, 3 + random() * 12),
        () => round(random() * 80, 40, 3 + random() * 12),
        () => slot(2 + random() * 10),
        () => star(random() * 80, random() * 80, 5 + random() * 20, 8)
    ]
    let count = 0

    for (let run = 0; run < 600; run += 1) {
        const area = shapes[run % shapes.length]()
        const holes = Array.from({ length: 1 + Math.floor(random() * 4) }, () =>
            openings[Math.floor(random() * openings.length)]()
        )
        const expected = compared([area], holes)
        const parts = new PcbAssemblyOpenings(holes).cut([area])
        if (!expected) continue

        const rest = sizeOf(parts) - sizeOf(expected)
        assert.ok(Math.abs(rest) < toleranceOf(holes), run + ': ' + rest)
        assert.equal(openEdges(parts), 0, 'run ' + run)
        count += 1
    }
    assert.ok(count > 550)
})

test('Edges that lie on each other do not disturb a cut', () => {
    const random = PolygonFixtures.random(5)
    const whole = (range) => Math.floor(random() * range) * 10
    const openings = [
        (x, y) => rectangle(x, y, x + 10 + whole(3), y + 10 + whole(2)),
        (x, y) =>
            PcbAssemblyMeshUtils.capsulePoints(x, y, x + 10 + whole(3), y, 5),
        (x, y) => round(x, y, 5 + whole(2))
    ]
    let count = 0

    for (let run = 0; run < 600; run += 1) {
        const [x, y] = [whole(8), whole(8)]
        const areas = [
            {
                outer: rectangle(x, y, x + 60 + whole(6), y + 50 + whole(5)),
                holes: [rectangle(x + 20, y + 20, x + 30, y + 40)]
            }
        ]
        const holes = Array.from({ length: 1 + whole(6) / 10 }, () =>
            openings[whole(openings.length) / 10](whole(16), whole(16))
        )
        const expected = compared(areas, holes)
        if (!expected) continue

        const rest =
            sizeOf(new PcbAssemblyOpenings(holes).cut(areas)) - sizeOf(expected)
        assert.ok(Math.abs(rest) < toleranceOf(holes), run + ': ' + rest)
        count += 1
    }
    assert.ok(count > 550)
})

test('Areas that cover no hole stay the same', () => {
    const area = {
        outer: rectangle(0, 0, 100, 60),
        holes: [round(50, 30, 15)]
    }
    const areas = [area]
    const cases = {
        'far away': round(300, 30, 10),
        'in a hole of the area': round(50, 30, 12),
        'as large as a hole of the area': round(50, 30, 15),
        'beside an edge': rectangle(100, 0, 140, 60),
        // The straight sides of round shapes reach a little into others.
        'with more corners': pairs(PolygonFixtures.circle(50, 30, 15, 48)),
        'without a place': [[NaN, 0], ...round(0, 0, 5).slice(1)]
    }

    for (const [name, hole] of Object.entries(cases)) {
        assert.equal(new PcbAssemblyOpenings([hole]).cut(areas), areas, name)
    }
    assert.equal(new PcbAssemblyOpenings([]).cut(areas), areas)
})

test('Areas that lie in a hole are gone', () => {
    const openings = new PcbAssemblyOpenings([
        rectangle(0, 0, 50, 50),
        round(25, 60, 10)
    ])
    const kept = { outer: rectangle(100, 0, 120, 20), holes: [] }

    assert.deepEqual(
        openings.cut([
            { outer: rectangle(10, 10, 40, 40), holes: [] },
            kept,
            // This one ends where the hole does. The next hole only touches it.
            { outer: rectangle(20, 20, 50, 50), holes: [] }
        ]),
        [kept]
    )
})

test('Holes keep their exact corners in the areas around them', () => {
    const hole = rectangle(40, 20, 60, 40)
    const area = (outer) => ({ outer, holes: [] })
    const openings = new PcbAssemblyOpenings([hole])
    const [around] = openings.cut([area(rectangle(0, 0, 100, 60))])
    const [beside] = openings.cut([area(rectangle(0, 0, 50, 60))])
    const isCorner = (ring, [x, y]) =>
        ring.some((point) => point[0] === x && point[1] === y)

    assert.equal(around.holes.length, 1)
    assert.ok(hole.every((corner) => isCorner(around.holes[0], corner)))
    // Its outline runs into the hole and out of it again.
    assert.equal(beside.holes.length, 0)
    assert.equal(sizeOf([beside]), 50 * 60 - 10 * 20)
    for (const corner of [
        [50, 20],
        [40, 20],
        [40, 40],
        [50, 40]
    ]) {
        assert.ok(isCorner(beside.outer, corner), String(corner))
    }
})

test('Holes that overlap leave the island between them', () => {
    const plate = { outer: rectangle(0, 0, 100, 100), holes: [] }
    const frame = [
        rectangle(20, 20, 80, 30),
        rectangle(20, 70, 80, 80),
        rectangle(20, 20, 30, 80),
        rectangle(70, 20, 80, 80)
    ]
    const areas = new PcbAssemblyOpenings(frame).cut([plate])

    assert.deepEqual(
        areas.map((area) => sizeOf([area])),
        [100 * 100 - 60 * 60, 40 * 40]
    )
    assert.equal(openEdges(areas), 0)
})

test('A cut parts an area and keeps its holes at the right part', () => {
    const area = {
        outer: rectangle(0, 0, 200, 50),
        holes: [round(40, 25, 10), round(150, 25, 12)]
    }
    const areas = new PcbAssemblyOpenings([rectangle(80, -10, 90, 60)]).cut([
        area
    ])

    assert.deepEqual(
        areas.map(({ holes }) => holes.length),
        [1, 1]
    )
    // The larger part comes first.
    assert.ok(areas[0].outer.every(([x]) => x >= 90))
    assert.ok(areas[0].holes[0].every(([x]) => x > 130))
    assert.ok(areas[1].outer.every(([x]) => x <= 80))
    assert.ok(areas[1].holes[0].every(([x]) => x < 60))
})
