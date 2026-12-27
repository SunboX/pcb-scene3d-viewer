import { PcbScene3dAabbIndex } from './PcbScene3dAabbIndex.mjs'

/**
 * Closes the seams of a flat face that is split into triangles. The
 * triangulation leaves out points on a straight line, such as the corners of
 * rectangular holes in a row. The triangles beyond that line and the walls of
 * the body use them, so the body would have open edges there.
 */
export class PcbAssemblyTriangleSeams {
    /** Mils between a point and an edge that it lies on. */
    static #TOLERANCE = 1e-6

    /** @type {number[][]} */
    #triangles

    /** @type {number[][]} */
    #points

    /** @type {Map<number, number>} Place of the triangle at each directed edge, or -1 for a wall. */
    #edges = new Map()

    /**
     * Puts the points back that lie on edges of triangles.
     * @param {number[]} triangles Point indexes, three per counterclockwise triangle.
     * @param {number[][]} points Points of all loops, one after the other.
     * @param {number[]} starts Index of the first point of each counterclockwise loop, first that of the outline.
     * @returns {number[]} The same triangles if they have no open edges.
     */
    static close(triangles, points, starts) {
        // So many triangles only fit in if every point is a corner everywhere.
        const complete = points.length + 2 * (starts.length - 1) - 2
        return triangles.length / 3 >= complete
            ? triangles
            : new PcbAssemblyTriangleSeams(triangles, points, starts).#closed()
    }

    /**
     * @param {number[]} triangles Point indexes, three per triangle.
     * @param {number[][]} points Points.
     * @param {number[]} starts Index of the first point of each loop.
     */
    constructor(triangles, points, starts) {
        this.#points = points
        this.#triangles = Array.from(
            { length: triangles.length / 3 },
            (_, place) => triangles.slice(place * 3, place * 3 + 3)
        )
        this.#triangles.forEach((_, place) => this.#register(place))
        for (const [loop, start] of starts.entries()) {
            const end = starts[loop + 1] ?? points.length
            for (let index = start; index < end; index += 1) {
                const next = index + 1 < end ? index + 1 : start
                // The face lies on the left of the outline and on the right of
                // holes, and its walls run the other way.
                const [from, to] = loop ? [index, next] : [next, index]
                this.#edges.set(this.#key(from, to), -1)
            }
        }
    }

    /**
     * Splits the triangles at all open edges.
     * @returns {number[]}
     */
    #closed() {
        const count = this.#points.length
        const open = [...this.#edges.keys()]
            .map((key) => [Math.floor(key / count), key % count])
            .filter(([from, to]) => !this.#edges.has(this.#key(to, from)))
        const ends = new PcbScene3dAabbIndex([...new Set(open.flat())], {
            resolveBounds: (index) => this.#boundsOf(index, index)
        })
        for (const [from, to] of open) {
            if (this.#edges.get(this.#key(from, to)) < 0) continue

            let start = from
            for (const middle of this.#pointsBetween(from, to, ends)) {
                this.#split(start, middle, to)
                start = middle
            }
        }
        return this.#triangles.flat()
    }

    /**
     * Splits the triangle at an edge in two.
     * @param {number} from Start of the edge.
     * @param {number} middle Point on the edge.
     * @param {number} to End of the edge.
     * @returns {void}
     */
    #split(from, middle, to) {
        const place = this.#edges.get(this.#key(from, to))
        const tip = this.#triangles[place].find(
            (corner) => corner !== from && corner !== to
        )
        this.#triangles[place] = [from, middle, tip]
        this.#triangles.push([middle, to, tip])
        this.#register(place)
        this.#register(this.#triangles.length - 1)
    }

    /**
     * Finds the ends of open edges that lie between the ends of an edge.
     * @param {number} from Start of the edge.
     * @param {number} to End of the edge.
     * @param {PcbScene3dAabbIndex} ends Ends of all open edges.
     * @returns {number[]} One point for each place, in the direction of the edge.
     */
    #pointsBetween(from, to, ends) {
        const tolerance = PcbAssemblyTriangleSeams.#TOLERANCE
        const [x, y] = this.#points[from]
        const [endX, endY] = this.#points[to]
        const length = Math.hypot(endX - x, endY - y)
        const [dx, dy] = [(endX - x) / length, (endY - y) / length]
        let last = 0
        return ends
            .query(this.#boundsOf(from, to))
            .map((index) => {
                const [pointX, pointY] = this.#points[index]
                const [wayX, wayY] = [pointX - x, pointY - y]
                return {
                    index,
                    along: wayX * dx + wayY * dy,
                    beside: Math.abs(wayX * dy - wayY * dx)
                }
            })
            .filter(
                ({ along, beside }) =>
                    beside <= tolerance && along < length - tolerance
            )
            .sort((first, second) => first.along - second.along)
            .filter(({ along }) => {
                if (along <= last + tolerance) return false
                last = along
                return true
            })
            .map(({ index }) => index)
    }

    /**
     * Notes which triangle has which edges.
     * @param {number} place Place of the triangle.
     * @returns {void}
     */
    #register(place) {
        const triangle = this.#triangles[place]
        for (const [corner, from] of triangle.entries()) {
            this.#edges.set(this.#key(from, triangle[(corner + 1) % 3]), place)
        }
    }

    /**
     * Returns the key of a directed edge.
     * @param {number} from Start of the edge.
     * @param {number} to End of the edge.
     * @returns {number}
     */
    #key(from, to) {
        return from * this.#points.length + to
    }

    /**
     * Returns the box around two points.
     * @param {number} first Index of the first point.
     * @param {number} second Index of the second point.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    #boundsOf(first, second) {
        const tolerance = PcbAssemblyTriangleSeams.#TOLERANCE
        const [x, y] = this.#points[first]
        const [otherX, otherY] = this.#points[second]
        return {
            minX: Math.min(x, otherX) - tolerance,
            minY: Math.min(y, otherY) - tolerance,
            maxX: Math.max(x, otherX) + tolerance,
            maxY: Math.max(y, otherY) + tolerance
        }
    }
}
