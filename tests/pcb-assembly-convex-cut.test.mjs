import assert from 'node:assert/strict'
import test from 'node:test'
import polygonClipping from 'polygon-clipping'

import { PcbAssemblyConvexCut } from '../src/PcbAssemblyConvexCut.mjs'
import { PcbAssemblyMeshUtils } from '../src/PcbAssemblyMeshUtils.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

/** Outline that most openings of these tests are cut from. */
const PLATE = rectangle(0, 0, 10, 4)

/**
 * Builds a rectangle that runs counterclockwise.
 * @param {number} left Left side.
 * @param {number} low Lower side.
 * @param {number} right Right side.
 * @param {number} high Upper side.
 * @returns {number[][]}
 */
function rectangle(left, low, right, high) {
    return [
        [left, low],
        [right, low],
        [right, high],
        [left, high]
    ]
}

/**
 * Returns the size of an outline.
 * @param {number[][]} ring Corners.
 * @returns {number}
 */
function sizeOf(ring) {
    const doubled = ring.reduce((sum, [x, y], index) => {
        const [lastX, lastY] = ring.at(index - 1)
        return sum + lastX * y - x * lastY
    }, 0)
    return Math.abs(doubled) / 2
}

/**
 * Returns the size of each part without its openings.
 * @param {{ outer: number[][], holes: number[][][] }[]} parts Parts.
 * @returns {number[]}
 */
function sizesOf(parts) {
    return parts.map(({ outer, holes }) =>
        holes.reduce((size, hole) => size - sizeOf(hole), sizeOf(outer))
    )
}

/**
 * Builds a stroke or a hole at a made-up place.
 * @param {() => number} random Generator of numbers.
 * @param {number} spread Range of the places.
 * @returns {number[][]}
 */
function randomCapsule(random, spread) {
    const [x, y] = [random() * spread, random() * spread]
    const angle = random() * 2 * Math.PI
    const length = random() < 0.4 ? 0 : random() * spread
    return PcbAssemblyMeshUtils.capsulePoints(
        x,
        y,
        x + length * Math.cos(angle),
        y + length * Math.sin(angle),
        2 + random() * 25,
        24
    )
}

test('An opening leaves the parts of the outline beside it', () => {
    const cases = [
        ['within the outline', rectangle(4, 1, 6, 3), [36], 1],
        ['at one side', rectangle(4, 3, 6, 5), [38], 0],
        ['at a corner', rectangle(9, 3, 11, 5), [39], 0],
        ['at an end', rectangle(9, 1, 11, 3), [38], 0],
        ['from side to side', rectangle(4, -1, 6, 5), [16, 16], 0],
        ['around the outline', rectangle(-1, -1, 11, 5), [], 0],
        ['apart', rectangle(20, 0, 22, 4), [40], 0]
    ]

    for (const [name, opening, sizes, holeCount] of cases) {
        for (const corners of [opening, opening.toReversed()]) {
            const parts = PcbAssemblyConvexCut.cut(PLATE, corners)

            assert.deepEqual(sizesOf(parts), sizes, name)
            assert.equal(parts[0]?.holes.length || 0, holeCount, name)
        }
    }
    assert.deepEqual(
        sizesOf(
            PcbAssemblyConvexCut.cut(PLATE.toReversed(), rectangle(4, -1, 6, 5))
        ),
        [16, 16]
    )
})

test('Strokes at made-up places lose what a general comparison takes away', () => {
    const random = PolygonFixtures.random(11)

    for (let run = 0; run < 3000; run += 1) {
        const stroke = randomCapsule(random, 60)
        const hole = randomCapsule(random, 60)
        const expected = polygonClipping
            .difference([stroke], [hole])
            .map(([outer, ...holes]) => ({ outer, holes }))
        const parts = PcbAssemblyConvexCut.cut(stroke, hole)

        const [sizes, expectedSizes] = [parts, expected].map((list) =>
            sizesOf(list).sort((first, second) => first - second)
        )
        assert.equal(sizes.length, expectedSizes.length, `Run ${run}`)
        sizes.forEach((size, index) =>
            assert.ok(Math.abs(size - expectedSizes[index]) < 1e-6)
        )
    }
})

test('Openings that only touch the outline take nothing away', () => {
    const cornerAtCorner = [
        [10, 4],
        [14, 0],
        [14, 8]
    ]

    for (const opening of [rectangle(8, 4, 10, 6), cornerAtCorner]) {
        assert.deepEqual(
            sizesOf(PcbAssemblyConvexCut.cut(PLATE, opening)),
            [40]
        )
    }
})

test('Only a general comparison knows shared sides and notched openings', () => {
    const sharedSide = rectangle(5, 2, 10, 6)
    const notched = [
        [2, 1],
        [8, 1],
        [8, 3],
        [5, 2],
        [2, 3]
    ]
    const flatCorner = [[5, 1], ...rectangle(2, 1, 8, 3).slice(1), [2, 1]]

    for (const opening of [sharedSide, notched, flatCorner]) {
        assert.equal(PcbAssemblyConvexCut.cut(PLATE, opening), null)
    }
})
