/** @typedef {{ x: number, y: number }[]} Ring */

/**
 * Builds made-up outlines, drills, and boards out of plain points.
 */
export class PolygonFixtures {
    /**
     * Creates a generator of made-up numbers that repeats itself in every run.
     * @param {number} seed Any whole number.
     * @returns {() => number} Returns the next number from zero to below one.
     */
    static random(seed) {
        let state = seed | 0
        return () => {
            state = (state + 0x6d2b79f5) | 0
            let value = Math.imul(state ^ (state >>> 15), 1 | state)
            value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)
            return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32
        }
    }

    /**
     * Builds a ring of coordinate pairs.
     * @param {number[]} coordinates X and Y coordinates in turn.
     * @returns {Ring}
     */
    static ring(...coordinates) {
        return Array.from({ length: coordinates.length / 2 }, (_, index) => ({
            x: coordinates[index * 2],
            y: coordinates[index * 2 + 1]
        }))
    }

    /**
     * Builds a rectangle that runs counterclockwise.
     * @param {number} left Left side.
     * @param {number} low Lower side.
     * @param {number} right Right side.
     * @param {number} high Upper side.
     * @returns {Ring}
     */
    static rectangle(left, low, right, high) {
        return PolygonFixtures.ring(
            left,
            low,
            right,
            low,
            right,
            high,
            left,
            high
        )
    }

    /**
     * Builds a regular polygon that runs counterclockwise.
     * @param {number} x X coordinate of the center.
     * @param {number} y Y coordinate of the center.
     * @param {number} radius Radius.
     * @param {number} count Number of corners.
     * @param {number} [turn] Angle of the first corner.
     * @returns {Ring}
     */
    static circle(x, y, radius, count, turn = 0) {
        return Array.from({ length: count }, (_, index) => {
            const angle = turn + (2 * Math.PI * index) / count
            return {
                x: x + Math.cos(angle) * radius,
                y: y + Math.sin(angle) * radius
            }
        })
    }

    /**
     * Builds a star whose points and notches have made-up lengths.
     * @param {() => number} random Generator of numbers.
     * @param {number} radius Largest radius.
     * @param {number} count Number of corners.
     * @returns {Ring}
     */
    static star(random, radius, count) {
        return PolygonFixtures.circle(0, 0, radius, count).map(({ x, y }) => {
            const share = 0.4 + 0.6 * random()
            return { x: x * share, y: y * share }
        })
    }

    /**
     * Places round drills of 20 mil in even rows and columns, 100 mil apart.
     * @param {number} columns Number of columns.
     * @param {number} rows Number of rows.
     * @returns {{ outline: Ring, drills: Ring[] }}
     */
    static drillGrid(columns, rows) {
        return {
            outline: PolygonFixtures.rectangle(
                0,
                0,
                100 * (columns + 1),
                100 * (rows + 1)
            ),
            drills: Array.from({ length: columns * rows }, (_, index) =>
                PolygonFixtures.circle(
                    100 * (1 + (index % columns)),
                    100 * (1 + Math.floor(index / columns)),
                    20,
                    12
                )
            )
        }
    }

    /**
     * Computes the area of a ring.
     * @param {Ring} ring Ring.
     * @returns {number} Area, negative for a ring that runs clockwise.
     */
    static area(ring) {
        return ring.reduce((sum, point, index) => {
            const next = ring[(index + 1) % ring.length]
            return sum + (point.x * next.y - next.x * point.y) / 2
        }, 0)
    }

    /**
     * Tells whether a point lies inside of a ring.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @param {Ring} ring Ring.
     * @returns {boolean}
     */
    static isInside(x, y, ring) {
        const crossed = ring.filter((start, index) => {
            const end = ring[(index + 1) % ring.length]
            const share = (y - start.y) / (end.y - start.y)
            return (
                start.y > y !== end.y > y &&
                x < start.x + (end.x - start.x) * share
            )
        })
        return crossed.length % 2 === 1
    }

    /**
     * Measures the distance between a point and the border of a ring.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @param {Ring} ring Ring.
     * @returns {number}
     */
    static borderDistance(x, y, ring) {
        return Math.min(
            ...ring.map((start, index) => {
                const end = ring[(index + 1) % ring.length]
                const dx = end.x - start.x
                const dy = end.y - start.y
                const share =
                    ((x - start.x) * dx + (y - start.y) * dy) /
                    (dx * dx + dy * dy || 1)
                const place = Math.min(Math.max(share, 0), 1)
                return Math.hypot(
                    x - start.x - dx * place,
                    y - start.y - dy * place
                )
            })
        )
    }

    /**
     * Computes the area of triangles as seen from above.
     * @param {ArrayLike<number>} positions Coordinates, nine per triangle.
     * @returns {number}
     */
    static triangleArea(positions) {
        let area = 0
        for (let index = 0; index + 8 < positions.length; index += 9) {
            const [ax, ay, , bx, by, , cx, cy] = positions.slice(
                index,
                index + 9
            )
            area += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2
        }
        return area
    }

    /**
     * Counts the triangles that cover a point as seen from above.
     * @param {ArrayLike<number>} positions Coordinates, nine per triangle.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @returns {number}
     */
    static coverCount(positions, x, y) {
        let count = 0
        for (let index = 0; index + 8 < positions.length; index += 9) {
            const sides = [0, 3, 6].map((corner) => {
                const from = index + corner
                const to = index + ((corner + 3) % 9)
                return Math.sign(
                    (positions[to] - positions[from]) *
                        (y - positions[from + 1]) -
                        (positions[to + 1] - positions[from + 1]) *
                            (x - positions[from])
                )
            })
            if (sides[0] && sides[0] === sides[1] && sides[1] === sides[2]) {
                count += 1
            }
        }
        return count
    }
}
