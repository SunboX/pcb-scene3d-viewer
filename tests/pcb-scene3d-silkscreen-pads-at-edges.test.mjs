import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dInkProfile } from '../src/PcbScene3dInkProfile.mjs'
import { PcbScene3dSilkscreenFactory } from '../src/PcbScene3dSilkscreenFactory.mjs'
import { MeshFixtures } from './helpers/MeshFixtures.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const { borderDistance, circle, isInside, random, rectangle } = PolygonFixtures

/**
 * Compares a printed field with its outlines at even places.
 * @param {{ x: number, y: number }[]} points Outline of the field.
 * @param {{ x: number, y: number }[][]} holes Holes of the field.
 * @param {{ x: number, y: number }[][]} copperCutouts Pads.
 * @returns {string[]} Places where print is missing or too much.
 */
function findMistakes(points, holes, copperCutouts) {
    const group = PcbScene3dSilkscreenFactory.buildGroup(
        THREE,
        // Pieces of strokes get no edge covers, so the field ends exactly.
        { top: { fills: [{ points, holes, isStroke: true }], copperCutouts } },
        10,
        -10,
        (x, y) => ({ x, y })
    )
    const open = [...holes, ...copperCutouts]
    const places = Array.from({ length: 64 * 48 }, (_, index) => ({
        x: -57.3 + 8 * (index % 64),
        y: -41.7 + 8 * Math.floor(index / 64)
    }))
        // Circles consist of short straight lines.
        .filter(({ x, y }) =>
            [points, ...open].every((ring) => borderDistance(x, y, ring) > 0.25)
        )
    const seen = MeshFixtures.seenFromAbove(group, places)

    return places.flatMap(({ x, y }, index) => {
        const isPrinted =
            isInside(x, y, points) && !open.some((ring) => isInside(x, y, ring))
        if (isPrinted === Boolean(seen[index])) return []
        return [`${isPrinted ? 'missing' : 'too much'} at ${x}, ${y}`]
    })
}

test('a hole stays open below a round pad that lies on the edge as well', () => {
    const field = rectangle(0, 0, 400, 300)
    const hole = circle(100, 100, 50, 48)

    assert.deepEqual(findMistakes(field, [hole], [circle(20, 100, 50, 48)]), [])
})

test('raised ink stops at an edge pad and its overlapping hole on both faces', () => {
    const field = {
        points: rectangle(0, 0, 400, 300),
        holes: [circle(100, 100, 50, 48)],
        isStroke: true
    }
    const artwork = {
        fills: [field],
        copperCutouts: [circle(20, 100, 50, 48)]
    }
    const group = PcbScene3dSilkscreenFactory.buildGroup(
        THREE,
        { top: artwork, bottom: artwork },
        10,
        -10,
        (x, y) => ({ x, y }),
        {},
        PcbScene3dInkProfile
    )
    const bounds = new THREE.Box3().setFromObject(group)
    assert.ok(bounds.max.z > 10 && bounds.min.z < -10)
    for (const face of group.children) {
        const colors = MeshFixtures.seenFromAbove(face, [
            { x: 0.5, y: 100 },
            { x: 60, y: 100 },
            { x: 149.5, y: 100 },
            { x: 150.5, y: 100 },
            { x: 20, y: 150.5 }
        ])
        assert.deepEqual(colors.map(Boolean), [false, false, false, true, true])
    }
})

test('a round pad across two sides leaves the free corner where it is', () => {
    const [first, ...rest] = rectangle(0, 0, 400, 300)
    const pad = circle(25, 25, 30, 48)

    assert.deepEqual(findMistakes([first, ...rest], [], [pad]), [])
    // Gerber areas end with their first point.
    assert.deepEqual(findMistakes([first, ...rest, first], [], [pad]), [])
    assert.deepEqual(
        findMistakes([...rest, first, rest[0]].reverse(), [], [pad]),
        []
    )
})

test('a round pad that cuts a narrow field in two leaves both ends', () => {
    assert.deepEqual(
        findMistakes(rectangle(0, 0, 400, 60), [], [circle(200, 30, 50, 48)]),
        []
    )
})

test('fields with holes stop at pads of every shape and place', () => {
    const next = random(17)
    const mistakes = Array.from({ length: 40 }, (_, round) => {
        const place = () => [next() * 400, next() * 300]
        const holes = [
            circle(90 + next() * 40, 90 + next() * 100, 45, 48),
            rectangle(240, 70 + next() * 40, 330, 180 + next() * 60)
        ]
        const pads = Array.from({ length: 1 + (round % 6) }, (_, index) => {
            const [x, y] = place()
            const size = 15 + next() * 50
            if (index % 3 === 0) return circle(x, y, size, 48)
            if (index % 3 === 1) return circle(x, y, size, 4, next())
            return rectangle(x, y, x + size, y + 20)
        })
        return findMistakes(rectangle(0, 0, 400, 300), holes, pads).map(
            (mistake) => `board ${round}: ${mistake}`
        )
    }).flat()

    assert.deepEqual(mistakes, [])
})
