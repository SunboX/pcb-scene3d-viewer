import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import test from 'node:test'
import { PcbScene3dPrismCutter } from '../src/PcbScene3dPrismCutter.mjs'
import { PcbScene3dStrokeBuilder } from '../src/PcbScene3dStrokeBuilder.mjs'
import { PcbScene3dStrokeGeometryBuilder } from '../src/PcbScene3dStrokeGeometryBuilder.mjs'
import { PcbScene3dStrokeJoints } from '../src/PcbScene3dStrokeJoints.mjs'
import { PcbScene3dStrokeSampler } from '../src/PcbScene3dStrokeSampler.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const { coverCount, triangleArea } = PolygonFixtures
/** Largest distance between a curve and its straight pieces, with some room. */
const TOLERANCE = 0.031

/**
 * Builds a point.
 * @param {number} x X coordinate.
 * @param {number} y Y coordinate.
 * @returns {{ x: number, y: number }}
 */
function at(x, y) {
    return { x, y }
}

/**
 * Builds flat strokes.
 * @param {(strokes: PcbScene3dStrokeBuilder) => void} add Adds the strokes.
 * @param {object} [options] Options besides the height.
 * @returns {Float32Array}
 */
function build(add, options = {}) {
    const strokes = new PcbScene3dStrokeBuilder({ topZ: 0, ...options })
    add(strokes)
    return strokes.build()
}

/**
 * Splits triangles into flat ones by their height and upright ones.
 * @param {Float32Array} positions Coordinates, nine per triangle.
 * @returns {{ upper: number[], lower: number[], walls: number[] }}
 */
function splitSides(positions) {
    const sides = { upper: [], lower: [], walls: [] }
    for (let index = 0; index < positions.length; index += 9) {
        const triangle = positions.slice(index, index + 9)
        const heights = [triangle[2], triangle[5], triangle[8]]
        const isFlat = heights.every((height) => height === heights[0])
        if (!isFlat) sides.walls.push(...triangle)
        else if (heights[0] > 0) sides.upper.push(...triangle)
        else sides.lower.push(...triangle)
    }
    return sides
}

/**
 * Measures how long the walls are as seen from above.
 * @param {number[]} walls Coordinates of pairs of upright triangles.
 * @returns {number}
 */
function wallLength(walls) {
    let length = 0
    for (let index = 0; index < walls.length; index += 18) {
        length += Math.hypot(
            walls[index + 3] - walls[index],
            walls[index + 4] - walls[index + 1]
        )
    }
    return length
}

/**
 * Asserts that triangles cover a region and nothing beyond it.
 * @param {Float32Array} positions Coordinates, nine per triangle.
 * @param {(x: number, y: number) => number} distance Signed distance to the border of the region, negative inside.
 * @param {number} extent Half of the side of the square to look at.
 * @returns {void}
 */
function assertCovers(positions, distance, extent) {
    const random = PolygonFixtures.random(11)
    let insideCount = 0
    for (let count = 0; count < 1500; count += 1) {
        const x = (random() - 0.5) * 2 * extent
        const y = (random() - 0.5) * 2 * extent
        const value = distance(x, y)
        if (Math.abs(value) < TOLERANCE) continue

        const isCovered = coverCount(positions, x, y) > 0
        // A point on an edge between two triangles belongs to none of them.
        const isBeside = coverCount(positions, x + 1e-4, y + 2e-4) > 0
        assert.equal(isCovered || isBeside, value < 0, x + ' ' + y)
        if (value < 0) insideCount += 1
    }
    assert.ok(insideCount > 20)
}

/**
 * Measures the distance to the border of a round-ended stroke.
 * @param {number} x X coordinate.
 * @param {number} y Y coordinate.
 * @param {{ x: number, y: number }} start Start point.
 * @param {{ x: number, y: number }} end End point.
 * @param {number} width Width.
 * @returns {number} Negative inside.
 */
function strokeDistance(x, y, start, end, width) {
    return PolygonFixtures.borderDistance(x, y, [start, end]) - width / 2
}

/**
 * Asserts that two numbers are almost the same.
 * @param {number} actual Number.
 * @param {number} expected Number.
 * @param {number} tolerance Allowed difference.
 * @returns {void}
 */
function assertClose(actual, expected, tolerance) {
    assert.ok(
        Math.abs(actual - expected) <= tolerance,
        actual + ' instead of ' + expected
    )
}

test('stroke sampler takes as many pieces as a curve of its size needs', () => {
    for (const radius of [0.5, 2, 6, 40, 500, 9000]) {
        for (const sweep of [0.2, -1, Math.PI, 2 * Math.PI]) {
            const count = PcbScene3dStrokeSampler.segmentCount(radius, sweep)
            const step = Math.abs(sweep) / count
            assert.ok(radius * (1 - Math.cos(step / 2)) < TOLERANCE)
            assert.ok(step <= Math.PI / 4 + 1e-9)
            // One piece less would miss the curve or turn too far at once.
            const wider = Math.abs(sweep) / (count - 1)
            assert.ok(
                count === 1 ||
                    wider > Math.PI / 4 ||
                    radius * (1 - Math.cos(wider / 2)) > 0.029
            )
        }
    }
    assert.equal(PcbScene3dStrokeSampler.segmentCount(5, 0), 1)
    for (const radius of [1e12, 1e30, Infinity]) {
        const count = PcbScene3dStrokeSampler.segmentCount(radius, Math.PI)
        assert.ok(count >= 1 && count <= 4096, String(count))
    }
})

test('strokes cover a track with round ends', () => {
    const [start, end] = [at(-20, -8), at(25, 16)]
    const positions = build((strokes) => strokes.addTrack(start, end, 12))
    assertCovers(positions, (x, y) => strokeDistance(x, y, start, end, 12), 40)
    assertClose(triangleArea(positions), 51 * 12 + Math.PI * 36, 1)
})

test('strokes cover connected tracks as if each had two round ends', () => {
    for (let seed = 1; seed <= 6; seed += 1) {
        const random = PolygonFixtures.random(seed)
        const nodes = Array.from({ length: 7 }, () =>
            at((random() - 0.5) * 100, (random() - 0.5) * 100)
        )
        // Several tracks of different widths meet in most of the nodes.
        const tracks = Array.from({ length: 12 }, (_, index) => ({
            start: nodes[index % 7],
            end: nodes[(index * 3 + 1 + (index % 2)) % 7],
            width: [4, 4, 9, 2][index % 4]
        }))
        const positions = build((strokes) => {
            for (const { start, end, width } of tracks) {
                strokes.addTrack(start, end, width)
            }
        })
        assertCovers(
            positions,
            (x, y) =>
                Math.min(
                    ...tracks.map(({ start, end, width }) =>
                        strokeDistance(x, y, start, end, width)
                    )
                ),
            60
        )
    }
})

test('strokes leave out round ends that lie inside of other strokes', () => {
    const count = (add) => build(add).length / 9
    const single = count((strokes) =>
        strokes.addTrack(at(0, 0), at(100, 0), 10)
    )
    const straight = count((strokes) => {
        for (let x = 0; x < 100; x += 20) {
            strokes.addTrack(at(x, 0), at(x + 20, 0), 10)
        }
    })
    assert.equal(straight, single + 4 * 2)

    const crossing = count((strokes) => {
        strokes.addTrack(at(0, 0), at(50, 0), 10)
        strokes.addTrack(at(0, 0), at(-50, 0), 10)
        strokes.addTrack(at(0, 0), at(0, 50), 10)
        strokes.addTrack(at(0, 0), at(0, -50), 10)
    })
    // Four straight parts and four outer ends, nothing in the middle.
    assert.equal(crossing, 4 * 2 + 4 * ((single - 2) / 2))
})

test('strokes draw one wedge on the outer side of a bend', () => {
    const joints = new PcbScene3dStrokeJoints()
    const incoming = joints.add(at(0, 0), -1, 0, 5, 50)
    const outgoing = joints.add(at(0, 0), 0, 1, 5, 50)
    const { from, to } = joints.opening(incoming)
    assertClose(from, -Math.PI / 2, 1e-9)
    assertClose(to, 0, 1e-9)
    assert.equal(joints.opening(outgoing), null)

    const { HALF_CIRCLE } = PcbScene3dStrokeSampler
    const alone = joints.add(at(90, 0), 1, 0, 5, 50)
    assert.equal(joints.opening(alone), HALF_CIRCLE)
    const flat = joints.add(at(200, 0), 1, 0, 5, 50, false)
    assert.equal(joints.opening(flat), null)
})

test('stroke ends are only covered by strokes that are wide and long enough', () => {
    const { HALF_CIRCLE } = PcbScene3dStrokeSampler
    const joints = new PcbScene3dStrokeJoints()
    const wide = joints.add(at(0, 0), -1, 0, 5, 50)
    const narrow = joints.add(at(0, 0), 1, 0, 2, 50)
    assert.equal(joints.opening(wide), HALF_CIRCLE)
    assert.equal(joints.opening(narrow), null)

    const long = joints.add(at(100, 0), -1, 0, 5, 50)
    const short = joints.add(at(100, 0), 1, 0, 5, 3)
    assert.equal(joints.opening(long), HALF_CIRCLE)
    assert.equal(joints.opening(short), null)

    const near = joints.add(at(200, 0), -1, 0, 5, 50)
    const apart = joints.add(at(200.01, 0), 1, 0, 5, 50)
    assert.equal(joints.opening(near), HALF_CIRCLE)
    assert.equal(joints.opening(apart), HALF_CIRCLE)
})

test('stroke lines get a wedge at each bend', () => {
    const { bend } = PcbScene3dStrokeJoints
    assert.equal(bend(1, 0, 1, 0), null)
    const left = bend(1, 0, 0, 1)
    assertClose(left.from, -Math.PI / 2, 1e-9)
    assertClose(left.to, 0, 1e-9)
    const right = bend(1, 0, 0, -1)
    assertClose(right.from, 0, 1e-9)
    assertClose(right.to, Math.PI / 2, 1e-9)

    const points = [
        ...[at(-40, -30), at(-40, -30), at(10, -30), at(10, 0), at(-20, 20)],
        ...[at(-20, 20), at(30, 25), at(-40, 30)]
    ]
    const positions = build((strokes) => strokes.addLine(points, 7))
    assertCovers(
        positions,
        (x, y) =>
            Math.min(
                ...points
                    .slice(1)
                    .map((end, index) =>
                        strokeDistance(x, y, points[index], end, 7)
                    )
            ),
        50
    )
})

test('strokes cover arcs with round ends in both directions', () => {
    const arcs = [
        { radius: 30, width: 8, startAngle: 20, sweepAngle: 100 },
        { radius: 30, width: 8, startAngle: 20, sweepAngle: -250 },
        { radius: 25, width: 10, startAngle: 300, endAngle: 60 },
        { radius: 6, width: 12, startAngle: 0, sweepAngle: 90 }
    ]
    for (const arc of arcs) {
        for (const mirrorY of [false, true]) {
            const sweep = arc.sweepAngle ?? 120
            const positions = build((strokes) =>
                strokes.addArc(at(3, -2), arc, mirrorY)
            )
            const points = Array.from({ length: 721 }, (_, index) => {
                const degrees = arc.startAngle + (sweep * index) / 720
                const angle = (degrees * Math.PI) / 180
                return at(
                    3 + Math.cos(angle) * arc.radius,
                    -2 + Math.sin(angle) * arc.radius * (mirrorY ? -1 : 1)
                )
            })
            assertCovers(
                positions,
                (x, y) =>
                    Math.min(
                        ...points.map((point) =>
                            Math.hypot(x - point.x, y - point.y)
                        )
                    ) -
                    arc.width / 2,
                45
            )
        }
    }
})

test('strokes draw closed circles as rings or discs without ends', () => {
    const ring = build((strokes) =>
        strokes.addArc(at(0, 0), { radius: 40, width: 6 }, false)
    )
    assertCovers(ring, (x, y) => Math.abs(Math.hypot(x, y) - 40) - 3, 50)
    assertClose(triangleArea(ring), Math.PI * (43 ** 2 - 37 ** 2), 2)

    const disc = build((strokes) =>
        strokes.addArc(at(0, 0), { radius: 5, width: 10 }, false)
    )
    assertCovers(disc, (x, y) => Math.hypot(x, y) - 10, 15)
    assertClose(triangleArea(disc), Math.PI * 100, 2)
})

test('strokes connect tracks and arcs of several builders', () => {
    const joints = new PcbScene3dStrokeJoints()
    const tracks = new PcbScene3dStrokeBuilder({ topZ: 0, joints })
    const arcs = new PcbScene3dStrokeBuilder({ topZ: 0, joints })
    const arc = { radius: 20, width: 6, startAngle: 270, sweepAngle: 90 }
    tracks.addTrack(at(-40, 0), at(0, 0), 6)
    tracks.addTrack(at(20, 20), at(20, 60), 6)
    arcs.addArc(at(0, 20), arc, false)

    const alone = build((strokes) => strokes.addArc(at(0, 20), arc, false))
    const band = arcs.build()
    const caps = alone.length - band.length
    assert.ok(caps > 0)
    assert.equal(
        band.length / 18,
        PcbScene3dStrokeSampler.segmentCount(23, Math.PI / 2)
    )
    // Each track keeps the round end that nothing covers.
    assert.equal(tracks.build().length, 2 * 18 + caps)
})

test('stroke walls run along the outline and not between the triangles', () => {
    const add = (strokes) => strokes.addTrack(at(0, 0), at(80, 0), 10)
    const solid = splitSides(build(add, { topZ: 2, bottomZ: -2 }))
    const outline = 2 * 80 + Math.PI * 10
    assertClose(wallLength(solid.walls), outline, 0.2)
    assertClose(triangleArea(solid.upper), 800 + Math.PI * 25, 1)
    assertClose(triangleArea(solid.lower), triangleArea(solid.upper), 1e-3)

    const open = splitSides(
        build(add, { topZ: 2, bottomZ: -2, hasLowerSide: false })
    )
    assert.deepEqual(open.upper, solid.upper)
    assert.deepEqual(open.walls, solid.walls)
    assert.equal(open.lower.length, 0)

    const flat = splitSides(build(add, { topZ: 2 }))
    assert.deepEqual(flat.upper, solid.upper)
    assert.equal(flat.walls.length + flat.lower.length, 0)
})

test('stroke ends can go without their round cap or its wall', () => {
    const options = { topZ: 2, bottomZ: -2 }
    const add = (caps) =>
        splitSides(
            build(
                (strokes) => strokes.addTrack(at(0, 0), at(80, 0), 10, caps),
                options
            )
        )
    const cut = add({ capStartRound: false, capEndRound: false })
    assert.equal(triangleArea(cut.upper), 800)
    assert.equal(wallLength(cut.walls), 160)

    const open = add({ capEndSideWall: false })
    assertClose(triangleArea(open.upper), 800 + Math.PI * 25, 1)
    assertClose(wallLength(open.walls), 160 + Math.PI * 5, 0.1)
})

test('strokes without any length become dots', () => {
    const disc = (positions, radius) =>
        assertClose(triangleArea(positions), Math.PI * radius ** 2, 0.5)
    disc(
        build((strokes) => strokes.addTrack(at(5, 5), at(5, 5), 8)),
        4
    )
    disc(
        build((strokes) => strokes.addLine([at(5, 5), at(5, 5)], 8)),
        4
    )
    assert.equal(build((strokes) => strokes.addLine([at(5, 5)], 8)).length, 0)
    assert.equal(build(() => {}).length, 0)
})

test('strokes keep a smallest width and accept missing numbers', () => {
    const width = (value, options) => {
        const positions = build(
            (strokes) => strokes.addTrack(at(0, 0), at(80, 0), value),
            options
        )
        const heights = positions.filter((_, index) => index % 3 === 1)
        return Math.round((Math.max(...heights) - Math.min(...heights)) * 1e3)
    }
    assert.equal(width(0.2, { minWidth: 1.2 }), 1200)
    assert.equal(width(3, { minWidth: 1.2 }), 3000)
    assert.equal(width(undefined), 1000)
    assert.equal(width('4'), 4000)
    assert.ok(
        build((strokes) => strokes.addArc(at(0, 0), {}, false)).every(
            Number.isFinite
        )
    )
})

test('strokes are cut a few at a time, so the work can be followed', () => {
    const random = PolygonFixtures.random(5)
    const between = (from, to) => from + random() * (to - from)
    const count = 3000
    const tracks = Array.from({ length: count }, () => {
        const x = between(0, 1000)
        const y = between(0, 1000)
        return [at(x, y), at(x + between(-40, 40), y + between(-40, 40))]
    })
    const holes = Array.from({ length: 200 }, () => {
        const [x, y, size] = [between(0, 1000), between(0, 1000), between(2, 9)]
        return [
            at(x - size, y - size),
            at(x + size, y - size),
            at(x + size, y + size),
            at(x - size, y + size)
        ]
    })
    const create = (cutter) => {
        const strokes = new PcbScene3dStrokeBuilder({
            topZ: 1,
            bottomZ: 0,
            cutter
        })
        for (const [start, end] of tracks) strokes.addTrack(start, end, 4)
        return strokes
    }
    const expected = new PcbScene3dPrismCutter(holes).remaining(
        create(new PcbScene3dPrismCutter(holes)).build()
    )

    const cutter = new PcbScene3dPrismCutter(holes)
    let followed = 0
    const cutAt = []
    const { remaining } = cutter
    cutter.remaining = (positions) => {
        cutAt.push(followed)
        return remaining.call(cutter, positions)
    }
    const positions = create(cutter).buildCut(function* (strokes) {
        for (const stroke of strokes) {
            yield stroke
            followed += 1
        }
    })

    assert.deepEqual(positions, expected)
    assert.equal(followed, count)
    assert.ok(cutAt.length > 5, `${cutAt.length} portions`)
    const largest = Math.max(
        ...cutAt.map((done, index) => done - (cutAt[index - 1] ?? 0))
    )
    assert.ok(largest < count / 5, `${largest} strokes at once`)

    // Nothing has to be cut without a cutter.
    let passed = 0
    const whole = create(null).buildCut((strokes) => {
        passed = strokes.length
        return strokes
    })
    assert.equal(passed, count)
    assert.deepEqual(whole, create(null).build())
})

test('public stroke geometry appends to plain lists with all its options', () => {
    const positions = [1, 2, 3]
    PcbScene3dStrokeGeometryBuilder.appendTrack(
        positions,
        at(0, 0),
        at(80, 0),
        0.4,
        5,
        { minWidth: 2 }
    )
    assert.deepEqual(positions.slice(0, 3), [1, 2, 3])
    assert.equal(positions[5], 5)
    assertClose(triangleArea(positions.slice(3)), 160 + Math.PI, 0.2)

    // An arc that ends almost where it starts is a circle when that is asked for.
    const arc = { radius: 40, width: 6, startAngle: 0, sweepAngle: 359.5 }
    const area = (options) => {
        const triangles = []
        PcbScene3dStrokeGeometryBuilder.appendArc(
            triangles,
            at(0, 0),
            arc,
            5,
            false,
            options
        )
        return triangleArea(triangles)
    }
    const circle = Math.PI * (43 ** 2 - 37 ** 2)
    assertClose(area({ fullCircleEpsilon: 1 }), circle, 2)
    assert.ok(area() > circle + 20)
})

test('strokes of large boards are built quickly', () => {
    const start = performance.now()
    const positions = build(
        (strokes) => {
            for (let index = 0; index < 60000; index += 1) {
                const x = (index % 300) * 20
                const y = Math.floor(index / 300) * 30
                strokes.addTrack(at(x, y), at(x + 20, y + (index % 3) * 5), 6)
            }
        },
        { topZ: 1, bottomZ: -1 }
    )
    const elapsed = performance.now() - start
    assert.ok(positions.length > 60000 * 8 * 9)
    assert.ok(elapsed < 5000, 'took ' + Math.round(elapsed) + ' ms')
})
