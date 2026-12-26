/**
 * Cuts a convex opening out of a convex outline. A board can have thousands of
 * strokes beside holes, and a general comparison of polygons takes six times as
 * long for each of them.
 *
 * @typedef {{ side: number, place: number[], edge: number, leaves: boolean }} Crossing Where a side of the outline meets an edge of the opening.
 */
export class PcbAssemblyConvexCut {
    /**
     * Cuts the opening out of the outline.
     * @param {number[][]} outline Corners of the convex outline, all of them different.
     * @param {number[][]} opening Corners of the opening.
     * @returns {{ outer: number[][], holes: number[][][] }[] | null} What is left, or null if only a general comparison can tell.
     */
    static cut(outline, opening) {
        const outer = PcbAssemblyConvexCut.#turned(outline)
        const inner = PcbAssemblyConvexCut.#turned(opening)
        const lines = PcbAssemblyConvexCut.#lines(inner)
        if (!PcbAssemblyConvexCut.#isConvex(inner, lines)) return null

        const crossings = PcbAssemblyConvexCut.#crossings(outer, lines)
        if (!crossings) return null
        if (crossings.length) {
            return crossings.flatMap((crossing, index) =>
                crossing.leaves
                    ? PcbAssemblyConvexCut.#part(
                          outer,
                          inner,
                          crossing,
                          crossings[(index + 1) % crossings.length]
                      )
                    : []
            )
        }

        if (PcbAssemblyConvexCut.#isInside(lines, outer[0])) return []
        const hasHole = PcbAssemblyConvexCut.#isInside(
            PcbAssemblyConvexCut.#lines(outer),
            inner[0]
        )
        return [{ outer, holes: hasHole ? [inner] : [] }]
    }

    /**
     * Follows the outline from where it leaves the opening to where it enters
     * it again, and returns along the opening.
     * @param {number[][]} outer Counterclockwise outline.
     * @param {number[][]} inner Counterclockwise opening.
     * @param {Crossing} start Where the outline leaves the opening.
     * @param {Crossing} end Where it enters the opening again.
     * @returns {{ outer: number[][], holes: number[][][] }}
     */
    static #part(outer, inner, start, end) {
        const corners = [start.place]
        let corner = start.side
        do {
            corner = (corner + 1) % outer.length
            corners.push(outer[corner])
        } while (corner !== end.side)

        corners.push(end.place)
        for (let edge = end.edge; edge !== start.edge; ) {
            corners.push(inner[edge])
            edge = (edge || inner.length) - 1
        }
        return { outer: corners, holes: [] }
    }

    /**
     * Finds all places where the outline enters or leaves the opening, in their
     * order along the outline.
     * @param {number[][]} outer Counterclockwise outline.
     * @param {number[][]} lines Lines of the opening.
     * @returns {Crossing[] | null} Null if a corner touches the opening.
     */
    static #crossings(outer, lines) {
        const crossings = []
        const startsInside = PcbAssemblyConvexCut.#isInside(lines, outer[0])
        let isInside = startsInside
        for (let side = 0; side < outer.length; side += 1) {
            const from = outer[side]
            const to = outer[(side + 1) % outer.length]
            const run = PcbAssemblyConvexCut.#runInside(lines, from, to)
            if (run ? run.start > 0 === isInside : isInside) return null
            if (!run) continue

            const place = (share) => [
                from[0] + (to[0] - from[0]) * share,
                from[1] + (to[1] - from[1]) * share
            ]
            if (!isInside) {
                crossings.push({
                    side,
                    place: place(run.start),
                    edge: run.startEdge,
                    leaves: false
                })
            }
            isInside = run.end === 1
            if (!isInside) {
                crossings.push({
                    side,
                    place: place(run.end),
                    edge: run.endEdge,
                    leaves: true
                })
            }
        }
        return isInside === startsInside ? crossings : null
    }

    /**
     * Returns the part of a side that lies in the opening.
     * @param {number[][]} lines Lines of the opening.
     * @param {number[]} from Start of the side.
     * @param {number[]} to End of the side.
     * @returns {{ start: number, startEdge: number, end: number, endEdge: number } | null} Shares of the side and the edges that end the part.
     */
    static #runInside(lines, from, to) {
        const run = { start: 0, startEdge: -1, end: 1, endEdge: -1 }
        for (let edge = 0; edge < lines.length; edge += 1) {
            const [a, b, c] = lines[edge]
            const first = a * from[0] + b * from[1] + c
            const last = a * to[0] + b * to[1] + c
            if (first <= 0 && last <= 0) return null
            if (first >= 0 && last >= 0) continue

            const share = first / (first - last)
            if (first < 0 && share > run.start) {
                run.start = share
                run.startEdge = edge
            } else if (first > 0 && share < run.end) {
                run.end = share
                run.endEdge = edge
            }
        }
        return run.start < run.end ? run : null
    }

    /**
     * Tells whether a point lies on the inner side of all lines.
     * @param {number[][]} lines Lines of a convex shape.
     * @param {number[]} point Point.
     * @returns {boolean}
     */
    static #isInside(lines, [x, y]) {
        return lines.every(([a, b, c]) => a * x + b * y + c > 0)
    }

    /**
     * Returns the line through each side of a counterclockwise shape.
     * @param {number[][]} corners Corners.
     * @returns {number[][]} Factors for x and y and the rest. The sum is positive on the inner side.
     */
    static #lines(corners) {
        return corners.map(([x, y], index) => {
            const [nextX, nextY] = corners[(index + 1) % corners.length]
            const a = y - nextY
            const b = nextX - x
            return [a, b, -(a * x + b * y)]
        })
    }

    /**
     * Tells whether a counterclockwise shape turns to the left at every corner.
     * @param {number[][]} corners Corners.
     * @param {number[][]} lines Lines through its sides.
     * @returns {boolean}
     */
    static #isConvex(corners, lines) {
        return lines.every((line, index) =>
            PcbAssemblyConvexCut.#isInside(
                [line],
                corners[(index + 2) % corners.length]
            )
        )
    }

    /**
     * Returns the corners of a shape counterclockwise.
     * @param {number[][]} corners Corners.
     * @returns {number[][]}
     */
    static #turned(corners) {
        let area = 0
        let [lastX, lastY] = corners.at(-1)
        for (const [x, y] of corners) {
            area += lastX * y - x * lastY
            lastX = x
            lastY = y
        }
        return area < 0 ? [...corners].reverse() : corners
    }
}
