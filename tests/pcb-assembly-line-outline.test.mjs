import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbAssemblyLineOutline } from '../src/PcbAssemblyLineOutline.mjs'

const QUARTER = Math.PI / 2

/**
 * Lists points on an arc.
 * @param {number} x Middle.
 * @param {number} y Middle.
 * @param {number} radius Radius.
 * @param {number} from First angle.
 * @param {number} sweep Angle that it covers.
 * @param {number} pieces Number of straight pieces.
 * @returns {number[][]}
 */
function arc(x, y, radius, from, sweep, pieces) {
    return Array.from({ length: pieces + 1 }, (_, step) => {
        const angle = from + (sweep * step) / pieces
        return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)]
    })
}

/**
 * Lists the points of a closed line around a rectangle with round corners.
 * @param {number} width Width.
 * @param {number} height Height.
 * @param {number} radius Radius of its corners.
 * @returns {number[][]}
 */
function roundRectangle(width, height, radius) {
    const [right, top] = [width / 2 - radius, height / 2 - radius]
    const points = [
        ...arc(right, top, radius, 0, QUARTER, 6),
        ...arc(-right, top, radius, QUARTER, QUARTER, 6),
        ...arc(-right, -top, radius, QUARTER * 2, QUARTER, 6),
        ...arc(right, -top, radius, QUARTER * 3, QUARTER, 6)
    ]
    return [...points, points[0]]
}

/** Lines, half of their width, and the number of holes in each expected area. */
const LINES = {
    'a dot': { points: [[5, 5]], radius: 8, holes: [0] },
    'a straight piece': {
        points: [
            [0, 0],
            [60, 20]
        ],
        radius: 8,
        holes: [0]
    },
    'a line with bends to both sides': {
        points: [
            [0, 0],
            [100, 0],
            [140, 10],
            [140, 120],
            [220, 60],
            [260, 60]
        ],
        radius: 8,
        holes: [0]
    },
    'an arc of short pieces': {
        points: arc(0, 0, 50, 1, 4.5, 30),
        radius: 8,
        holes: [0]
    },
    'a line whose points come twice': {
        points: [
            [0, 0],
            [0, 0.0001],
            [80, 0],
            [80, 0],
            [80, 70]
        ],
        radius: 8,
        holes: [0]
    },
    'a closed line with round corners': {
        points: roundRectangle(200, 120, 30),
        radius: 8,
        holes: [1]
    },
    'a closed line that runs clockwise': {
        points: roundRectangle(200, 120, 30).reverse(),
        radius: 8,
        holes: [1]
    },
    'a closed line whose round corners are tighter than its width': {
        points: roundRectangle(90, 60, 3),
        radius: 8,
        holes: [1]
    },
    'a closed line with a notch': {
        points: [
            [0, 0],
            [200, 0],
            [200, 150],
            [120, 150],
            [120, 60],
            [60, 60],
            [60, 150],
            [0, 150],
            [0, 0]
        ],
        radius: 8,
        holes: [1]
    },
    'a closed line that covers all inside of it': {
        points: roundRectangle(30, 20, 5),
        radius: 12,
        holes: [0]
    },
    'a closed line that runs there and back': {
        points: [
            [0, 0],
            [30, -30],
            [10, -10],
            [0, 0]
        ],
        radius: 8,
        holes: [0]
    },
    'a line that turns back': {
        points: [
            [0, 0],
            [100, 0],
            [40, 0]
        ],
        radius: 8,
        holes: [0, 0]
    },
    'a line that crosses itself': {
        points: [
            [0, 0],
            [100, 0],
            [100, 60],
            [50, 60],
            [50, -60]
        ],
        radius: 8,
        holes: [0, 0]
    },
    'a closed line that crosses itself': {
        points: [
            [0, 0],
            [100, 80],
            [100, 0],
            [0, 80],
            [0, 0]
        ],
        radius: 8,
        holes: [0, 0]
    },
    'strokes that paint an area': {
        points: Array.from({ length: 12 }, (_, index) => [
            Math.floor((index + 1) / 2) % 2 ? 90 : 0,
            Math.floor(index / 2) * 10
        ]),
        radius: 8,
        holes: [0, 0, 0, 0, 0, 0]
    },
    // The bend takes more of the short piece than it has.
    'a bend at a piece shorter than the line is wide': {
        points: [
            [0, 0],
            [60, 0],
            [60, 5],
            [0, 40]
        ],
        radius: 8,
        holes: [0, 0]
    },
    'a line of very many pieces': {
        points: arc(0, 0, 400, 0, 5, 600),
        radius: 8,
        holes: [0, 0, 0]
    },
    'a closed line of very many pieces': {
        points: arc(0, 0, 400, 0, QUARTER * 4, 600),
        radius: 8,
        holes: [0, 0, 0]
    }
}

/**
 * Returns the distance between a place and a line.
 * @param {number[][]} points Points of the line.
 * @param {number} x Place.
 * @param {number} y Place.
 * @returns {number}
 */
function distanceTo(points, x, y) {
    return Math.min(
        ...points.map(([startX, startY], index) => {
            const [endX, endY] = points[index + 1] || points[index]
            const [wayX, wayY] = [endX - startX, endY - startY]
            const share =
                ((x - startX) * wayX + (y - startY) * wayY) /
                (wayX ** 2 + wayY ** 2 || 1)
            const place = Math.min(Math.max(share, 0), 1)
            return Math.hypot(
                x - startX - wayX * place,
                y - startY - wayY * place
            )
        })
    )
}

/**
 * Tells whether a ring lies around a place.
 * @param {number[][]} ring Corners.
 * @param {number} x Place.
 * @param {number} y Place.
 * @returns {boolean}
 */
function isInside(ring, x, y) {
    return ring.reduce((inside, [endX, endY], index) => {
        const [startX, startY] = ring.at(index - 1)
        const crosses =
            startY > y !== endY > y &&
            x < ((endX - startX) * (y - startY)) / (endY - startY) + startX
        return crosses ? !inside : inside
    }, false)
}

/**
 * Counts the pairs of sides that cross each other.
 * @param {number[][][]} rings Rings.
 * @returns {number}
 */
function countCrossings(rings) {
    const sides = rings.flatMap((ring) =>
        ring.map((end, index) => [ring.at(index - 1), end])
    )
    const areOnBothSides = ([[x, y], [toX, toY]], ends) => {
        const [first, second] = ends.map(
            ([endX, endY]) => (toX - x) * (endY - y) - (toY - y) * (endX - x)
        )
        return Math.min(first, second) < -1e-6 && Math.max(first, second) > 1e-6
    }
    return sides.reduce(
        (count, side, index) =>
            count +
            sides
                .slice(index + 1)
                .filter(
                    (other) =>
                        areOnBothSides(side, other) &&
                        areOnBothSides(other, side)
                ).length,
        0
    )
}

for (const [name, { points, radius, holes }] of Object.entries(LINES)) {
    test(
        'The outline of ' + name + ' covers the line and nothing beside it',
        () => {
            const areas = PcbAssemblyLineOutline.resolve(points, radius)
            assert.deepEqual(
                areas.map((area) => area.holes.length),
                holes
            )
            for (const area of areas) {
                assert.equal(countCrossings([area.outer, ...area.holes]), 0)
            }

            const [left, low] = [0, 1].map(
                (axis) =>
                    Math.min(...points.map((point) => point[axis])) - 2 * radius
            )
            const [right, high] = [0, 1].map(
                (axis) =>
                    Math.max(...points.map((point) => point[axis])) + 2 * radius
            )
            for (let step = 0; step < 6400; step += 1) {
                const x = left + ((right - left) * ((step % 80) + 0.37)) / 80
                const y =
                    low + ((high - low) * (Math.floor(step / 80) + 0.37)) / 80
                const distance = distanceTo(points, x, y)
                // Round ends have twelve straight sides.
                if (Math.abs(distance - radius) < radius * 0.01) continue

                assert.equal(
                    areas.some(
                        (area) =>
                            isInside(area.outer, x, y) &&
                            !area.holes.some((hole) => isInside(hole, x, y))
                    ),
                    distance < radius,
                    `${x.toFixed(2)} ${y.toFixed(2)}`
                )
            }
        }
    )
}

test('Gentle bends have one corner on each side and sharp ones are round', () => {
    const cornersOf = (degrees) => {
        const angle = (degrees * Math.PI) / 180
        const [{ outer }] = PcbAssemblyLineOutline.resolve(
            [
                [0, 0],
                [100, 0],
                [100 + 100 * Math.cos(angle), 100 * Math.sin(angle)]
            ],
            8
        )
        // Both round ends have thirteen corners.
        return outer.length - 26
    }

    assert.deepEqual(
        [0, 15, 30, 45, 90, -90].map(cornersOf),
        [2, 2, 4, 5, 8, 8]
    )
})
