import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dContourIndex } from '../src/PcbScene3dContourIndex.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const TOLERANCE = 0.001

test('contour index tells points and circles inside of made-up contours', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
        const random = PolygonFixtures.random(seed)
        const contour =
            seed % 3
                ? PolygonFixtures.star(random, 500, 3 + Math.floor(seed * 9))
                : PolygonFixtures.rectangle(-400, -300, 400, 300)
        if (seed % 2) contour.reverse()
        const index = new PcbScene3dContourIndex(contour)
        for (let count = 0; count < 200; count += 1) {
            const x = (random() - 0.5) * 1200
            const y = (random() - 0.5) * 1200
            const radius = random() * 80
            const distance = PolygonFixtures.borderDistance(x, y, contour)
            // Rounding decides about points right on the edge of the tolerance.
            if (Math.abs(distance - radius) < 0.01 || distance < 0.05) continue

            const expected = PolygonFixtures.isInside(x, y, contour)
            assert.equal(index.containsPoint(x, y), expected)
            assert.equal(
                index.containsCircle(x, y, radius),
                expected && distance > radius + TOLERANCE
            )
        }
    }
})

test('contour index leaves out the border', () => {
    const contour = PolygonFixtures.star(PolygonFixtures.random(7), 500, 90)
    const index = new PcbScene3dContourIndex(contour)
    contour.forEach((start, position) => {
        const end = contour[(position + 1) % contour.length]
        for (const share of [0, 0.25, 0.5, 1]) {
            assert.equal(
                index.containsPoint(
                    start.x + (end.x - start.x) * share,
                    start.y + (end.y - start.y) * share
                ),
                false
            )
        }
    })

    const square = new PcbScene3dContourIndex(
        PolygonFixtures.rectangle(0, 0, 100, 100)
    )
    assert.equal(square.containsCircle(20, 50, 19.99), true)
    assert.equal(square.containsCircle(20, 50, 20), false)
    assert.equal(square.containsCircle(20, 50, 90), false)
    assert.equal(square.containsCircle(-20, 50, 5), false)
    assert.equal(square.containsPoint(50, 100), false)
    assert.equal(square.containsPoint(50, 99.9), true)
})

test('contour index accepts contours without any area', () => {
    for (const contour of [
        [],
        PolygonFixtures.ring(5, 5),
        PolygonFixtures.ring(0, 5, 100, 5, 50, 5)
    ]) {
        const index = new PcbScene3dContourIndex(contour)
        assert.equal(index.containsPoint(5, 5), false)
        assert.equal(index.containsPoint(5, 6), false)
        assert.equal(index.containsCircle(5, 6, 1), false)
    }
})

test('contour index is built once per contour', () => {
    const contour = PolygonFixtures.rectangle(0, 0, 100, 100)
    const index = PcbScene3dContourIndex.of(contour)
    assert.equal(PcbScene3dContourIndex.of(contour), index)
    assert.notEqual(PcbScene3dContourIndex.of([...contour]), index)
    assert.equal(index.containsPoint(50, 50), true)
})
