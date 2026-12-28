import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import test from 'node:test'
import earcut from 'earcut'
import { PcbScene3dPolygonGrid } from '../src/PcbScene3dPolygonGrid.mjs'
import { PcbScene3dPolygonTriangulator } from '../src/PcbScene3dPolygonTriangulator.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

/** @typedef {import('./helpers/PolygonFixtures.mjs').Ring} Ring */

const { circle, rectangle, ring } = PolygonFixtures

/**
 * Lists the coordinates of an outline and its holes one after the other.
 * @param {Ring[]} rings Outline, followed by the holes.
 * @returns {{ coordinates: number[], holeStarts: number[] }}
 */
function flatten(rings) {
    const coordinates = []
    const starts = []
    for (const points of rings) {
        starts.push(coordinates.length / 2)
        for (const { x, y } of points) coordinates.push(x, y)
    }
    return { coordinates, holeStarts: starts.slice(1) }
}

/**
 * Compares the triangles of a polygon with those of earcut, which three.js uses.
 * @param {Ring[]} rings Outline, followed by the holes.
 * @param {string} [message] Name of the polygon.
 * @returns {number[]} Triangles.
 */
function assertSameTriangles(rings, message) {
    const { coordinates, holeStarts } = flatten(rings)
    const triangles = PcbScene3dPolygonTriangulator.triangulate(
        coordinates,
        holeStarts
    )
    assert.deepEqual(triangles, earcut(coordinates, holeStarts), message)
    return triangles
}

test('polygon triangulation splits outlines without holes like three.js', () => {
    const outlines = {
        triangle: ring(0, 0, 40, 0, 0, 30),
        rectangle: rectangle(0, 0, 40, 30),
        notched: ring(
            ...[0, 0, 90, 0, 90, 40, 50, 40],
            ...[50, 50, 90, 50, 90, 90, 0, 90]
        ),
        round: circle(5, 7, 300, 120),
        flat: ring(0, 0, 10, 0, 20, 0, 30, 0),
        point: ring(4, 4)
    }
    for (const [name, outline] of Object.entries(outlines)) {
        assertSameTriangles([outline], name)
        assertSameTriangles([[...outline].reverse()], name + ', turned')
        assertSameTriangles([[...outline, outline[0]]], name + ', closed')
    }
    assert.deepEqual(PcbScene3dPolygonTriangulator.triangulate([], []), [])
})

test('dense convex rings preserve ear order without searching for blockers', (t) => {
    const search = t.mock.method(PcbScene3dPolygonGrid.prototype, 'someAround')
    const outline = circle(41, -9, 70, 257).map(({ x, y }) => ({ x: 2 * x, y }))
    assertSameTriangles([outline])
    assertSameTriangles([outline.toReversed()])
    assert.equal(search.mock.callCount(), 0)

    const notched = outline.with(27, { x: 82, y: -9 })
    assertSameTriangles([notched])
    assert.ok(search.mock.callCount() > 0)
    assertSameTriangles([outline, rectangle(50, -20, 70, 0)])
})

test('a crossing outline can develop blocking corners as ears are removed', () => {
    const ring = circle(0, 0, 60, 101)
    const crossing = ring.map((_, i) => ring[(i * 3) % ring.length])
    assertSameTriangles([crossing])
    assertSameTriangles([crossing.toReversed()])
})

test('polygon triangulation connects drills in even rows like three.js', () => {
    // Many drills start at the same height or at the same distance.
    const { outline, drills } = PolygonFixtures.drillGrid(14, 9)
    const triangles = assertSameTriangles([outline, ...drills])
    assert.equal(triangles.length / 3, 4 + 126 * 12 + 2 * 126 - 2)

    assertSameTriangles([outline, ...drills.map((drill) => drill.toReversed())])
    assertSameTriangles([outline.toReversed(), ...drills.toReversed()])
})

test('polygon triangulation accepts holes that touch or repeat each other', () => {
    const board = rectangle(0, 0, 400, 300)
    const square = rectangle(100, 100, 140, 140)
    const cases = {
        'same hole twice': [square, square, circle(200, 200, 15, 9)],
        'common side': [square, rectangle(140, 100, 180, 140)],
        'common corner': [square, rectangle(140, 140, 180, 180)],
        'common start': [square, ring(100, 100, 60, 80, 60, 60)],
        'hole at the outline': [rectangle(0, 50, 30, 80), square],
        'hole in a corner': [rectangle(370, 270, 400, 300), square],
        crossing: [square, rectangle(120, 90, 200, 120)],
        nested: [square, rectangle(110, 110, 120, 120)],
        points: [ring(50, 50), ring(50, 50), ring(60, 200), square],
        line: [ring(20, 20, 80, 20), square],
        'repeated points': [
            [square[0], square[0], ...square.slice(1), square[3], square[0]]
        ]
    }
    // With many points both ways to look for one inside of a triangle are used.
    const others = PolygonFixtures.drillGrid(9, 7).drills.map((drill) =>
        drill.map(({ x, y }) => ({ x: 230 + x / 7, y: 20 + y / 4 }))
    )
    for (const [name, holes] of Object.entries(cases)) {
        assertSameTriangles([board, ...holes], name)
        assertSameTriangles([board, ...holes, ...others], name + ', many')
        assertSameTriangles([board, ...others, ...holes], name + ', at the end')
    }
})

test('polygon triangulation equals three.js on made-up boards', () => {
    for (let seed = 1; seed <= 250; seed += 1) {
        const random = PolygonFixtures.random(seed)
        // Even coordinates lead to many points on common lines.
        const step = random() < 0.5 ? 5 : 0
        const snap = (value) => (step ? Math.round(value / step) * step : value)
        const width = snap(100 + random() * 500)
        const height = snap(100 + random() * 500)
        const isRound = random() < 0.5
        const outline = isRound
            ? circle(
                  width / 2,
                  height / 2,
                  Math.min(width, height) / 2,
                  5 + Math.floor(random() * 70)
              )
            : rectangle(0, 0, width, height)
        const xs = outline.map(({ x }) => x)
        const ys = outline.map(({ y }) => y)
        const place = (values, radius) => {
            const min = Math.min(...values) + radius
            const max = Math.max(...values) - radius
            return min + random() * (max - min)
        }
        const holes = Array.from({ length: Math.floor(random() * 90) }, () => {
            const radius = 2 + random() * 12
            return circle(
                place(xs, radius),
                place(ys, radius),
                radius,
                random() < 0.1 ? 1 : 3 + Math.floor(random() * 12),
                random() < 0.5 ? 0 : random() * 6
            ).map(({ x, y }) => ({
                x: Math.min(Math.max(snap(x), Math.min(...xs)), width),
                y: Math.min(Math.max(snap(y), Math.min(...ys)), height)
            }))
        }).filter((hole) =>
            hole.every(
                ({ x, y }) => x <= Math.max(...xs) && y <= Math.max(...ys)
            )
        )
        assertSameTriangles([outline, ...holes], 'board ' + seed)
    }
})

test('polygon triangulation accepts holes beyond the outline', () => {
    const { outline, drills } = PolygonFixtures.drillGrid(6, 6)
    const { coordinates, holeStarts } = flatten([
        outline,
        rectangle(650, 340, 760, 360),
        circle(900, 900, 10, 12),
        ...drills
    ])
    const triangles = PcbScene3dPolygonTriangulator.triangulate(
        coordinates,
        holeStarts
    )
    assert.ok(triangles.length > 0)
    assert.ok(triangles.every((index) => index < coordinates.length / 2))
})

test('polygon triangulation stays fast with thousands of drills', () => {
    const { outline, drills } = PolygonFixtures.drillGrid(100, 60)
    const { coordinates, holeStarts } = flatten([outline, ...drills])
    const start = performance.now()
    const triangles = PcbScene3dPolygonTriangulator.triangulate(
        coordinates,
        holeStarts
    )
    const elapsed = performance.now() - start
    assert.equal(triangles.length / 3, 4 + 6000 * 12 + 2 * 6000 - 2)
    assert.ok(elapsed < 4000, 'took ' + Math.round(elapsed) + ' ms')
})
