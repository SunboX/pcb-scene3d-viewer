import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dAabbIndex } from '../src/PcbScene3dAabbIndex.mjs'
import { PcbScene3dCopperOcclusionPlanes } from '../src/PcbScene3dCopperOcclusionPlanes.mjs'
import { PcbScene3dPrismCutter } from '../src/PcbScene3dPrismCutter.mjs'
import { PcbScene3dPrismIndex } from '../src/PcbScene3dPrismIndex.mjs'
import { PcbScene3dStrokeBuilder } from '../src/PcbScene3dStrokeBuilder.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const { circle, coverCount, random, rectangle, ring, star } = PolygonFixtures

/**
 * Builds made-up cutouts of all kinds, spread over a square.
 * @param {number} count Number of cutouts.
 * @param {number} size Side of the square.
 * @param {number} seed Seed of the numbers.
 * @returns {{ x: number, y: number }[][]}
 */
function createCutouts(count, size, seed) {
    const next = random(seed)
    return Array.from({ length: count }, (_, index) => {
        const x = next() * size
        const y = next() * size
        const reach = 2 + next() * 6
        const shapes = [
            () => rectangle(x - reach, y - 3, x + reach, y + 3),
            () => circle(x, y, reach, 8 + (index % 40)),
            () =>
                star(next, reach, 14).map((point) => ({
                    x: point.x + x,
                    y: point.y + y
                }))
        ]
        return shapes[index % shapes.length]()
    })
}

/**
 * Tells whether two boxes touch.
 * @param {object} one Box.
 * @param {object} other Box.
 * @returns {boolean}
 */
function touch(one, other) {
    return (
        one.minX <= other.maxX &&
        one.maxX >= other.minX &&
        one.minY <= other.maxY &&
        one.maxY >= other.minY
    )
}

/**
 * Builds the box around a circle.
 * @param {number} x X coordinate of its center.
 * @param {number} y Y coordinate of its center.
 * @param {number} radius Radius.
 * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
 */
function around(x, y, radius) {
    return {
        minX: x - radius,
        minY: y - radius,
        maxX: x + radius,
        maxY: y + radius
    }
}

test('a search with a limit ends as soon as enough items are found', () => {
    const items = Array.from({ length: 500 }, (_, index) => ({
        bounds: around(index % 25, Math.floor(index / 25), 0.4)
    }))
    const index = new PcbScene3dAabbIndex(items)
    const everything = around(12, 10, 100)
    for (const limit of [1, 2, 7]) {
        const found = index.query(everything, { limit })
        assert.equal(new Set(found).size, limit)
    }
    assert.equal(index.query(everything, { limit: 9999 }).length, 500)
    assert.deepEqual(index.query(around(-50, 0, 1), { limit: 1 }), [])
})

test('a place finds all prisms of the cutouts near it in their order', () => {
    const cutouts = createCutouts(400, 300, 5)
    const index = new PcbScene3dPrismIndex(cutouts)
    const prisms = PcbScene3dCopperOcclusionPlanes.prepare(cutouts)
    const next = random(6)
    let foundCount = 0
    for (let count = 0; count < 300; count += 1) {
        const bounds = around(next() * 300, next() * 300, next() * 20)
        const expected = prisms.filter((prism) => touch(prism.bounds, bounds))
        const found = index.near(bounds)
        const order = found
            .filter((prism) => touch(prism.bounds, bounds))
            .map(({ planes }) => planes.join())
        assert.deepEqual(
            order,
            expected.map(({ planes }) => planes.join())
        )
        foundCount += expected.length
    }
    assert.ok(foundCount > 500)
})

test('a place states that many cutouts lie there instead of listing them', () => {
    const cutouts = Array.from({ length: 9 }, (_, index) =>
        rectangle(index * 10, 0, index * 10 + 5, 5)
    )
    const index = new PcbScene3dPrismIndex(cutouts)
    assert.equal(index.near(around(40, 0, 100), 6), null)
    assert.equal(index.near(around(2, 2, 1), 6).length, 1)
    assert.equal(index.near(around(40, 0, 100)).length, 9)
    assert.deepEqual(index.near(around(0, 90, 1), 6), [])
})

test('round cutouts are also found between their points', () => {
    // The prism of a circle reaches past the straight lines between its points.
    const index = new PcbScene3dPrismIndex([circle(0, 0, 100, 8, Math.PI / 8)])
    const [prism] = index.near(around(98, 0, 1))
    assert.ok(prism.bounds.maxX >= 100)
})

test('only circles in one prism as a whole are taken away', () => {
    const cutter = new PcbScene3dPrismCutter([
        rectangle(0, 0, 20, 10),
        rectangle(20, 0, 40, 10),
        circle(100, 0, 10, 48)
    ])
    assert.equal(cutter.takesCircle(10, 5, 4), true)
    assert.equal(cutter.takesCircle(10, 5, 5.5), false)
    // It lies in two prisms, but in none of them as a whole.
    assert.equal(cutter.takesCircle(20, 5, 4), false)
    assert.equal(cutter.takesCircle(104, 0, 5), true)
    assert.equal(cutter.takesCircle(108, 0, 5), false)
    assert.equal(cutter.takesCircle(60, 5, 1), false)
    assert.equal(new PcbScene3dPrismCutter([]).takesCircle(0, 0, 1), false)
})

test('dents that nobody can see leave a cutout in one piece', () => {
    const dented = (depth) =>
        ring(0, 0, 50, depth, 100, 0, 100, 40, 50, 40 - depth, 0, 40)
    const planes = (outline) =>
        PcbScene3dCopperOcclusionPlanes.prepare([outline])

    const [whole, ...others] = planes(dented(0.01))
    assert.deepEqual(others, [])
    assert.deepEqual(whole.bounds, { minX: 0, minY: 0, maxX: 100, maxY: 40 })
    assert.equal(planes(dented(0.01).reverse()).length, 1)
    // A real notch stays free, whichever way the outline runs.
    for (const outline of [dented(2), dented(2).reverse()]) {
        const prisms = planes(outline)
        assert.ok(prisms.length > 1)
        const holds = (x, y) =>
            prisms.some(({ planes: numbers }) => {
                const { PLANE_LENGTH } = PcbScene3dCopperOcclusionPlanes
                for (let at = 0; at < numbers.length; at += PLANE_LENGTH) {
                    const height =
                        numbers[at] * x + numbers[at + 1] * y - numbers[at + 2]
                    if (height < 0) return false
                }
                return true
            })
        assert.equal(holds(50, 1), false)
        assert.equal(holds(50, 39), false)
        assert.equal(holds(50, 20), true)
        assert.equal(holds(10, 1), true)
    }
})

test('long tracks between many pads are cut like everything else', () => {
    // Each triangle reaches past dozens of pads, and most of them past none.
    const pads = Array.from({ length: 60 }, (_, index) =>
        rectangle(
            index * 10,
            index % 2 ? 8 : -14,
            index * 10 + 6,
            index % 2 ? 14 : -8
        )
    )
    const strokes = new PcbScene3dStrokeBuilder({ topZ: 0 })
    strokes.addTrack({ x: -20, y: 0 }, { x: 620, y: 0 }, 8)
    strokes.addTrack({ x: -20, y: -11 }, { x: 620, y: 11 }, 4)
    const cut = new PcbScene3dPrismCutter(pads).cut(strokes.build())
    const inPad = (x, y) =>
        pads.some(
            ([low, , high]) =>
                x > low.x && x < high.x && y > low.y && y < high.y
        )
    const next = random(8)
    let freeCount = 0
    for (let count = 0; count < 4000; count += 1) {
        const x = next() * 600
        const y = (next() - 0.5) * 30
        const slanted = Math.abs(y - (x - 300) * (22 / 640)) * 0.99941
        const isInk = Math.min(Math.abs(y) - 4, slanted - 2)
        if (Math.abs(isInk) < 0.05) continue

        const isFree = isInk > 0 || inPad(x, y)
        assert.equal(coverCount(cut, x, y) === 0, isFree, x + ' ' + y)
        if (isFree) freeCount += 1
    }
    assert.ok(freeCount > 1000 && freeCount < 3500)
})

test('round ends of tracks in pads are not even built', () => {
    const pads = [circle(0, 0, 30, 48), rectangle(80, -20, 120, 20)]
    const build = (cutter) => {
        const strokes = new PcbScene3dStrokeBuilder({ topZ: 0, cutter })
        strokes.addTrack({ x: 0, y: 0 }, { x: 100, y: 0 }, 10)
        strokes.addTrack({ x: 100, y: 0 }, { x: 100, y: 90 }, 10)
        return strokes.build()
    }
    const cutter = new PcbScene3dPrismCutter(pads)
    const all = build(null)
    const needed = build(cutter)
    // Two straight parts and the free end remain.
    assert.ok(needed.length < all.length * 0.6)

    const [before, after] = [all, needed].map((list) => cutter.cut(list))
    const next = random(9)
    let covered = 0
    for (let count = 0; count < 3000; count += 1) {
        const x = next() * 160 - 30
        const y = next() * 160 - 40
        const isCovered = coverCount(before, x, y) > 0
        assert.equal(coverCount(after, x, y) > 0, isCovered, x + ' ' + y)
        if (isCovered) covered += 1
    }
    assert.ok(covered > 50)
})
