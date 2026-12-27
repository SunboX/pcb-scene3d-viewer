/**
 * An opening in the faces of an exported board: a hole, or the area of several
 * holes that overlap each other.
 *
 * @typedef {{ lines: number[][], x: number, y: number, tolerance: number }} OpeningCore Lines around the inner part of a hole, its middle, and the distance between both edges.
 */
export class PcbAssemblyOpening {
    /**
     * Mils that an opening is wider than its hole. Copper often ends exactly
     * where a hole begins, and edges on each other have no clear order.
     */
    static #WIDENING = 1e-5
    /**
     * Share of the half width of a hole that copper may reach into it. The
     * sides of round shapes are straight, so the edge of a pad lies partly
     * within a hole that has more sides, or as many at other angles.
     */
    static #TOLERANCE = 0.03
    /** Mils that copper may reach into large holes at most. */
    static #MAX_TOLERANCE = 1
    /** Turn between two sides that still counts as straight. */
    static #STRAIGHT = 1e-6

    /** @type {number[][][]} */
    #outlines

    /** @type {number[][][]} */
    #rings

    /** @type {number[][][]} */
    #lines

    /** @type {OpeningCore[] | null} */
    #cores

    /** @type {{ minX: number, minY: number, maxX: number, maxY: number }} */
    #bounds

    /**
     * @param {number[][][]} rings Outline of the opening, and the outlines of islands within it.
     * @param {number[][][]} [holes] Loops of the holes that it consists of.
     */
    constructor(rings, holes = [rings[0]]) {
        this.#outlines = rings.map((ring, index) =>
            PcbAssemblyOpening.turned(ring, index === 0)
        )
        this.#rings = this.#outlines.map(PcbAssemblyOpening.#widened)
        this.#lines = this.#rings.map((ring) =>
            PcbAssemblyOpening.#linesOf(ring).map(([a, b, c]) => [
                a,
                b,
                c,
                PcbAssemblyOpening.#WIDENING * Math.hypot(a, b)
            ])
        )
        const cores = holes.map(PcbAssemblyOpening.#coreOf)
        this.#cores = cores.every(Boolean) ? cores : null
        this.#bounds = PcbAssemblyOpening.boundsOf(this.#rings[0])
    }

    /**
     * Returns the outline counterclockwise and the islands clockwise, so that
     * the opening lies on the left of every side.
     * @returns {number[][][]}
     */
    get outlines() {
        return this.#outlines
    }

    /**
     * Returns the outlines with sides that lie a little outside, corner by
     * corner.
     * @returns {number[][][]}
     */
    get rings() {
        return this.#rings
    }

    /**
     * Returns the line through each side of each ring: factors for x and y and
     * the rest, whose sum is positive on the left, and this sum on the side of
     * the outline.
     * @returns {number[][][]}
     */
    get lines() {
        return this.#lines
    }

    /**
     * Returns the inner parts of the holes. Copper that reaches none of them
     * only follows the edge.
     * @returns {OpeningCore[] | null} Null if a hole has notches, so that every touch counts.
     */
    get cores() {
        return this.#cores
    }

    /** @returns {{ minX: number, minY: number, maxX: number, maxY: number }} */
    get bounds() {
        return this.#bounds
    }

    /**
     * Returns how many mils copper may reach into the opening.
     * @returns {number}
     */
    get tolerance() {
        return this.#cores
            ? Math.max(...this.#cores.map(({ tolerance }) => tolerance))
            : PcbAssemblyOpening.#MAX_TOLERANCE
    }

    /**
     * Returns a point in the opening: the middle of the widest part at half of
     * its height.
     * @returns {number[]}
     */
    get middle() {
        const y = (this.#bounds.minY + this.#bounds.maxY) / 2
        const places = this.#rings
            .flatMap((ring) =>
                ring.flatMap(([endX, endY], index) => {
                    const [startX, startY] = ring.at(index - 1)
                    return startY > y !== endY > y
                        ? [
                              startX +
                                  ((endX - startX) * (y - startY)) /
                                      (endY - startY)
                          ]
                        : []
                })
            )
            .sort((first, second) => first - second)
        let [start, end] = places
        for (let index = 2; index < places.length; index += 2) {
            if (places[index + 1] - places[index] > end - start) {
                start = places[index]
                end = places[index + 1]
            }
        }
        return [(start + end) / 2, y]
    }

    /**
     * Tells whether a point lies in the opening.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @returns {boolean}
     */
    contains(x, y) {
        return this.#rings.reduce(
            (isInside, ring) =>
                PcbAssemblyOpening.isInRing(ring, x, y) ? !isInside : isInside,
            false
        )
    }

    /**
     * Tells whether a point lies in a ring.
     * @param {number[][]} ring Corners.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @returns {boolean}
     */
    static isInRing(ring, x, y) {
        let isInside = false
        let [lastX, lastY] = ring.at(-1)
        for (const [nextX, nextY] of ring) {
            if (
                lastY > y !== nextY > y &&
                x < ((nextX - lastX) * (y - lastY)) / (nextY - lastY) + lastX
            ) {
                isInside = !isInside
            }
            lastX = nextX
            lastY = nextY
        }
        return isInside
    }

    /**
     * Returns twice the area of a ring.
     * @param {number[][]} ring Corners.
     * @returns {number} Positive for a counterclockwise ring.
     */
    static doubledArea(ring) {
        let doubled = 0
        let [lastX, lastY] = ring.at(-1)
        for (const [x, y] of ring) {
            doubled += lastX * y - x * lastY
            lastX = x
            lastY = y
        }
        return doubled
    }

    /**
     * Returns a ring that runs in the wanted direction.
     * @param {number[][]} ring Corners.
     * @param {boolean} isCounterclockwise Wanted direction.
     * @returns {number[][]}
     */
    static turned(ring, isCounterclockwise) {
        return PcbAssemblyOpening.doubledArea(ring) > 0 === isCounterclockwise
            ? ring
            : [...ring].reverse()
    }

    /**
     * Returns the box around a ring. Points without a place do not count.
     * @param {number[][]} ring Corners.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static boundsOf(ring) {
        let [minX, minY, maxX, maxY] = [
            Infinity,
            Infinity,
            -Infinity,
            -Infinity
        ]
        for (const [x, y] of ring) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
        }
        return { minX, minY, maxX, maxY }
    }

    /**
     * Moves the sides of a ring to the right by the widening.
     * @param {number[][]} ring Corners, with the opening on the left.
     * @returns {number[][]}
     */
    static #widened(ring) {
        const normals = ring.map(([x, y], index) => {
            const [nextX, nextY] = ring[(index + 1) % ring.length]
            const length = Math.hypot(nextX - x, nextY - y) || 1
            return [(nextY - y) / length, (x - nextX) / length]
        })
        return ring.map(([x, y], index) => {
            const [lastX, lastY] = normals.at(index - 1)
            const [nextX, nextY] = normals[index]
            // Sharp corners would move further than their sides.
            const share = Math.max(1 + lastX * nextX + lastY * nextY, 0.1)
            const step = PcbAssemblyOpening.#WIDENING / share
            return [x + (lastX + nextX) * step, y + (lastY + nextY) * step]
        })
    }

    /**
     * Returns the lines through the sides of a ring.
     * @param {number[][]} ring Corners.
     * @returns {number[][]}
     */
    static #linesOf(ring) {
        return ring.map(([x, y], index) => {
            const [nextX, nextY] = ring[(index + 1) % ring.length]
            const a = y - nextY
            const b = nextX - x
            return [a, b, -(a * x + b * y)]
        })
    }

    /**
     * Resolves the inner part of a hole.
     * @param {number[][]} hole Corners.
     * @returns {OpeningCore | null} Null for a hole with notches.
     */
    static #coreOf(hole) {
        const lines = PcbAssemblyOpening.#linesOf(
            PcbAssemblyOpening.turned(hole, true)
        )
            .map(([a, b, c]) => {
                const length = Math.hypot(a, b)
                return [a / length, b / length, c / length]
            })
            .filter(([a]) => Number.isFinite(a))
        const isConvex = lines.every(([a, b], index) => {
            const [nextA, nextB] = lines[(index + 1) % lines.length]
            return a * nextB - b * nextA > -PcbAssemblyOpening.#STRAIGHT
        })
        if (!isConvex) return null

        const [x, y] = [0, 1].map(
            (axis) =>
                hole.reduce((sum, point) => sum + point[axis], 0) / hole.length
        )
        const halfWidth = Math.min(
            ...lines.map(([a, b, c]) => a * x + b * y + c)
        )
        const tolerance = Math.min(
            halfWidth * PcbAssemblyOpening.#TOLERANCE,
            PcbAssemblyOpening.#MAX_TOLERANCE
        )
        return {
            lines: lines.map(([a, b, c]) => [a, b, c - tolerance]),
            x,
            y,
            tolerance
        }
    }
}
