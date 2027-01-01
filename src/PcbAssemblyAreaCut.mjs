import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbAssemblyOpening } from './PcbAssemblyOpening.mjs'
import { PcbScene3dAabbIndex } from './PcbScene3dAabbIndex.mjs'
import { PcbScene3dContourIndex } from './PcbScene3dContourIndex.mjs'
import { PcbScene3dHoleUnion } from './PcbScene3dHoleUnion.mjs'

/**
 * Cuts openings out of an area by walking along the edges of both: along the
 * area until it runs into an opening, back along the opening until it leaves
 * the area, and on. All other points stay as they are. A general comparison of
 * polygons takes more than a second for a large copper area.
 *
 * @typedef {{ outer: number[][], holes: number[][][] }} Area Outline of an area and of its holes.
 * @typedef {{ ring: number, side: number, isForward: boolean, minX: number, minY: number, maxX: number, maxY: number, x1: number, y1: number, x2: number, y2: number }} Edge Side of a ring from its left to its right end, so that two sides on each other have the same numbers.
 * @typedef {{ x: number, y: number, enters: boolean, opening: PcbAssemblyOpening, openingRing: number, ring: number, side: number, share: number, openingSide: number, openingShare: number, next?: Crossing, corners?: number, last?: Crossing, following?: Crossing, openingCorners?: number, isUsed?: boolean }} Crossing Place where a side of the area meets a side of an opening.
 */
export class PcbAssemblyAreaCut {
    /**
     * Steps per mil of the grid that points are placed on. Two sides that meet
     * apart from rounding have the same points there.
     */
    static #GRID = 2 ** 20
    /**
     * Share of the tolerance of an opening up to which the mean width of a part
     * beside it is only a remainder of rounding.
     */
    static #REMAINDER = 0.5
    /** Number of sides from which an index finds the ones near an opening. */
    static #MIN_SIDES_FOR_INDEX = 100

    /** @type {number[][][]} Outline counterclockwise and holes clockwise, so that the area lies on the left of every side. */
    #rings

    /** @type {Edge[]} */
    #edges

    /** @type {PcbScene3dAabbIndex | null} */
    #index

    /** @type {number} */
    #maxX

    /**
     * Cuts openings out of an area.
     * @param {Area} area Area.
     * @param {PcbAssemblyOpening[]} openings Openings that lie apart from each other.
     * @returns {Area[]} The area itself if it covers none of them.
     */
    static cut(area, openings) {
        return PcbAssemblyAreaCut.#divided(area, openings, false).outside
    }

    /**
     * Divides an area at the edges of openings. Both parts share the points of
     * these edges, so that together they are as large as the area.
     * @param {Area} area Area.
     * @param {PcbAssemblyOpening[]} openings Openings that lie apart from each other.
     * @returns {{ outside: Area[], inside: Area[] }} Outside is the area itself if it covers none of them.
     */
    static split(area, openings) {
        return PcbAssemblyAreaCut.#divided(area, openings, true)
    }

    /**
     * @param {Area} area Area.
     * @param {PcbAssemblyOpening[]} openings Openings that lie apart from each other.
     * @param {boolean} keepsInside Whether the parts in the openings are wanted.
     * @returns {{ outside: Area[], inside: Area[] }}
     */
    static #divided(area, openings, keepsInside) {
        const whole = { outside: [area], inside: [] }
        const [outer, ...holes] = [area.outer, ...area.holes]
            .map(PcbAssemblyAreaCut.#cleaned)
            .filter((ring, index) => index === 0 || ring.length > 2)
        if (outer.length < 3) return whole

        const cut = new PcbAssemblyAreaCut([outer, ...holes])
        const covered = openings.filter((opening) => cut.#covers(opening))
        if (!covered.length) return whole
        return (
            cut.#along(covered, keepsInside) ||
            cut.#compared(covered, keepsInside) ||
            whole
        )
    }

    /**
     * @param {number[][][]} rings Outline and holes.
     */
    constructor(rings) {
        this.#rings = rings.map((ring, index) =>
            PcbAssemblyOpening.turned(ring, index === 0)
        )
        this.#edges = this.#rings.flatMap(PcbAssemblyAreaCut.#edgesOf)
        this.#index =
            this.#edges.length < PcbAssemblyAreaCut.#MIN_SIDES_FOR_INDEX
                ? null
                : new PcbScene3dAabbIndex(this.#edges, {
                      resolveBounds: (edge) => edge
                  })
        this.#maxX = PcbAssemblyOpening.boundsOf(this.#rings[0]).maxX
    }

    /**
     * Tells whether the area covers any part of an opening but its edge.
     * @param {PcbAssemblyOpening} opening Opening.
     * @returns {boolean}
     */
    #covers(opening) {
        const { bounds, cores, rings } = opening
        const edges = this.#edgesNear(bounds)
        if (!cores) {
            const isMet = (edge) =>
                rings.some(
                    (_, ring) =>
                        PcbAssemblyAreaCut.#crossingsOf(edge, opening, ring)
                            .length
                )
            return (
                edges.some(isMet) ||
                this.#contains(...rings[0][0]) ||
                opening.contains(...this.#rings[0][0])
            )
        }

        return cores.some(
            ({ lines, x, y }) =>
                edges.some((edge) =>
                    PcbAssemblyAreaCut.#runsThrough(lines, edge)
                ) || this.#contains(x, y)
        )
    }

    /**
     * Divides the area along the edges of openings.
     * @param {PcbAssemblyOpening[]} openings Openings.
     * @param {boolean} keepsInside Whether the parts in the openings are wanted.
     * @returns {{ outside: Area[], inside: Area[] } | null} Null if only a general comparison can tell.
     */
    #along(openings, keepsInside) {
        const crossings = []
        const isMet = this.#rings.map(() => false)
        const isCovered = this.#rings.map(() => false)
        const loops = []
        const innerLoops = []
        for (const opening of openings) {
            const edges = this.#edgesNear(opening.bounds)
            const found = opening.rings.map((ring, index) =>
                edges.flatMap((edge) =>
                    PcbAssemblyAreaCut.#crossingsOf(edge, opening, index)
                )
            )
            for (const [index, list] of found.entries()) {
                const ring = opening.rings[index]
                if (!list.length) {
                    if (this.#contains(...ring[0])) {
                        loops.push([...opening.outlines[index]].reverse())
                        innerLoops.push(opening.outlines[index])
                    }
                } else if (!this.#linkAlongOpening(ring, list)) {
                    return null
                }
            }
            for (const crossing of found.flat()) {
                crossings.push(crossing)
                isMet[crossing.ring] = true
            }
            for (const ring of new Set(edges.map((edge) => edge.ring))) {
                isCovered[ring] ||= opening.contains(...this.#rings[ring][0])
            }
        }

        if (!this.#linkAlongRings(crossings)) return null
        const parts = this.#walk(crossings)
        const innerParts = keepsInside ? this.#walkInside(crossings) : []
        if (!parts || !innerParts) return null

        const apart = this.#rings.filter((_, index) => !isMet[index])
        const covered = this.#rings.filter(
            (_, index) => !isMet[index] && isCovered[index]
        )
        loops.push(...parts, ...apart.filter((ring) => !covered.includes(ring)))
        innerLoops.push(...innerParts, ...covered)
        return {
            outside: PcbAssemblyAreaCut.#areasOf(loops),
            inside: keepsInside ? PcbAssemblyAreaCut.#areasOf(innerLoops) : []
        }
    }

    /**
     * Follows the edges that are left.
     * @param {Crossing[]} crossings Linked crossings.
     * @returns {number[][][] | null} Loops, or null if one does not close.
     */
    #walk(crossings) {
        const loops = []
        for (const start of crossings) {
            if (start.enters || start.isUsed) continue

            const loop = []
            let tolerance = 0
            let leaving = start
            do {
                if (leaving.isUsed) return null
                leaving.isUsed = true
                loop.push([leaving.x, leaving.y])
                const ring = this.#rings[leaving.ring]
                for (let step = 1; step <= leaving.corners; step += 1) {
                    loop.push(ring[(leaving.side + step) % ring.length])
                }

                const entering = leaving.next
                loop.push([entering.x, entering.y])
                tolerance = Math.max(tolerance, entering.opening.tolerance)
                const outline = entering.opening.outlines[entering.openingRing]
                for (let step = 0; step < entering.openingCorners; step += 1) {
                    loop.push(outline.at(entering.openingSide - step))
                }
                leaving = entering.last
            } while (leaving !== start)
            if (PcbAssemblyAreaCut.#isWide(loop, tolerance)) loops.push(loop)
        }
        return loops
    }

    /**
     * Follows the edges of what lies in the openings: along the area until it
     * leaves an opening, and on along the opening until the area enters it.
     * @param {Crossing[]} crossings Linked crossings.
     * @returns {number[][][] | null} Loops, or null if one does not close.
     */
    #walkInside(crossings) {
        const loops = []
        const used = new Set()
        for (const start of crossings) {
            if (!start.enters || used.has(start)) continue

            const loop = []
            let entering = start
            do {
                if (used.has(entering)) return null
                used.add(entering)
                loop.push([entering.x, entering.y])
                const ring = this.#rings[entering.ring]
                for (let step = 1; step <= entering.corners; step += 1) {
                    loop.push(ring[(entering.side + step) % ring.length])
                }

                const leaving = entering.next
                loop.push([leaving.x, leaving.y])
                entering = leaving.following
                const outline = leaving.opening.outlines[leaving.openingRing]
                for (let step = 1; step <= entering.openingCorners; step += 1) {
                    loop.push(
                        outline[(leaving.openingSide + step) % outline.length]
                    )
                }
            } while (entering !== start)
            if (PcbAssemblyAreaCut.#isWide(loop, start.opening.tolerance)) {
                loops.push(loop)
            }
        }
        return loops
    }

    /**
     * Links the crossings of all rings of the area in the order of the way
     * along them. A way that enters an opening has to leave the same one next.
     * @param {Crossing[]} crossings Crossings.
     * @returns {boolean} False if their order is not certain.
     */
    #linkAlongRings(crossings) {
        const lists = new Map()
        for (const crossing of crossings) {
            const list = lists.get(crossing.ring)
            if (list) list.push(crossing)
            else lists.set(crossing.ring, [crossing])
        }

        return [...lists].every(([ring, list]) => {
            list.sort(
                (first, second) =>
                    first.side - second.side || first.share - second.share
            )
            return list.every((crossing, index) => {
                const isLast = index === list.length - 1
                const next = list[isLast ? 0 : index + 1]
                crossing.next = next
                crossing.corners =
                    next.side -
                    crossing.side +
                    (isLast ? this.#rings[ring].length : 0)
                return (
                    crossing.enters !== next.enters &&
                    (!crossing.enters || crossing.opening === next.opening)
                )
            })
        })
    }

    /**
     * Links the crossings of one ring of an opening in the order of the way
     * along it.
     * @param {number[][]} ring Ring of the opening.
     * @param {Crossing[]} list Crossings.
     * @returns {boolean} False if their order is not certain.
     */
    #linkAlongOpening(ring, list) {
        const isSamePlace = (first, second) =>
            first.openingSide === second.openingSide &&
            first.openingShare === second.openingShare
        list.sort(
            (first, second) =>
                first.openingSide - second.openingSide ||
                first.openingShare - second.openingShare
        )
        for (let index = 1; index < list.length; index += 1) {
            if (!isSamePlace(list[index - 1], list[index])) continue

            // Two sides of the area on each other: a slit in it, or a spike.
            const after = list[(index + 1) % list.length]
            const [x, y] = PcbAssemblyAreaCut.#middleBetween(
                ring,
                list[index],
                after
            )
            if (list[index].enters === this.#contains(x, y)) {
                list.splice(index - 1, 2, list[index], list[index - 1])
            }
            index += 1
            if (after !== list[0] && isSamePlace(list[index - 1], after)) {
                return false
            }
        }

        return list.every((crossing, index) => {
            const last = list.at(index - 1)
            crossing.last = last
            last.following = crossing
            crossing.openingCorners =
                crossing.openingSide -
                last.openingSide +
                (index ? 0 : ring.length)
            return crossing.enters !== last.enters
        })
    }

    /**
     * Divides the area with a general comparison of polygons.
     * @param {PcbAssemblyOpening[]} openings Openings.
     * @param {boolean} keepsInside Whether the parts in the openings are wanted.
     * @returns {{ outside: Area[], inside: Area[] } | null} Null if the comparison fails.
     */
    #compared(openings, keepsInside) {
        const tolerance = Math.max(...openings.map((entry) => entry.tolerance))
        const polygons = openings.map(({ rings }) => rings)
        const combine = (operation) =>
            PcbScene3dHoleUnion.combine(operation, [[this.#rings], polygons])
                ?.map((rings) => rings.map(PcbAssemblyAreaCut.#cleaned))
                .filter(([outer]) =>
                    PcbAssemblyAreaCut.#isWide(outer, tolerance)
                )
                .map(([outer, ...holes]) => ({ outer, holes }))
        const outside = combine('difference')
        const inside = keepsInside ? combine('intersection') : []
        return outside && inside ? { outside, inside } : null
    }

    /**
     * Returns the sides whose boxes meet a box.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds Box.
     * @returns {Edge[]}
     */
    #edgesNear(bounds) {
        if (this.#index) return this.#index.query(bounds)
        return this.#edges.filter(
            ({ minX, minY, maxX, maxY }) =>
                minX <= bounds.maxX &&
                maxX >= bounds.minX &&
                minY <= bounds.maxY &&
                maxY >= bounds.minY
        )
    }

    /**
     * Tells whether a point lies in the area.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @returns {boolean}
     */
    #contains(x, y) {
        const edges = this.#index
            ? this.#index.query({ minX: x, minY: y, maxX: this.#maxX, maxY: y })
            : this.#edges
        let isInside = false
        for (const { x1, y1, x2, y2 } of edges) {
            if (
                y1 > y !== y2 > y &&
                x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1
            ) {
                isInside = !isInside
            }
        }
        return isInside
    }

    /**
     * Returns the sides of a ring.
     * @param {number[][]} corners Corners.
     * @param {number} ring Place of the ring.
     * @returns {Edge[]}
     */
    static #edgesOf(corners, ring) {
        return corners.map(([x, y], side) => {
            const [nextX, nextY] = corners[(side + 1) % corners.length]
            const isForward = x < nextX || (x === nextX && y < nextY)
            const [x1, y1, x2, y2] = isForward
                ? [x, y, nextX, nextY]
                : [nextX, nextY, x, y]
            return {
                ring,
                side,
                isForward,
                minX: x1,
                minY: Math.min(y1, y2),
                maxX: x2,
                maxY: Math.max(y1, y2),
                x1,
                y1,
                x2,
                y2
            }
        })
    }

    /**
     * Finds the places where a side of the area meets a ring of an opening.
     * Every corner lies on one side of every line, even one that touches it.
     * @param {Edge} edge Side of the area.
     * @param {PcbAssemblyOpening} opening Opening.
     * @param {number} openingRing Place of the ring.
     * @returns {Crossing[]}
     */
    static #crossingsOf(edge, opening, openingRing) {
        const { ring, side, isForward, x1, y1, x2, y2 } = edge
        const corners = opening.rings[openingRing]
        const lines = opening.lines[openingRing]
        const crossings = []
        for (let index = 0; index < lines.length; index += 1) {
            const [a, b, c, margin] = lines[index]
            const first = a * x1 + b * y1 + c
            const last = a * x2 + b * y2 + c
            if (first > 0 === last > 0) continue

            const [startX, startY] = corners[index]
            const [endX, endY] = corners[(index + 1) % corners.length]
            const start = (x2 - x1) * (startY - y1) - (y2 - y1) * (startX - x1)
            const end = (x2 - x1) * (endY - y1) - (y2 - y1) * (endX - x1)
            if (start > 0 === end > 0) continue

            const share = first / (first - last)
            // The place itself lies on the edge of the hole.
            const exact = (first - margin) / (first - last)
            const place = Math.min(Math.max(exact, 0), 1)
            crossings.push({
                x: x1 + (x2 - x1) * place,
                y: y1 + (y2 - y1) * place,
                enters: last > 0 === isForward,
                ring,
                side,
                share: isForward ? share : 1 - share,
                opening,
                openingRing,
                openingSide: index,
                openingShare: start / (start - end)
            })
        }
        return crossings
    }

    /**
     * Tells whether a part of a side lies within convex lines.
     * @param {number[][]} lines Lines.
     * @param {Edge} edge Side.
     * @returns {boolean}
     */
    static #runsThrough(lines, { x1, y1, x2, y2 }) {
        let start = 0
        let end = 1
        for (const [a, b, c] of lines) {
            const first = a * x1 + b * y1 + c
            const last = a * x2 + b * y2 + c
            if (first <= 0 && last <= 0) return false
            if (first >= 0 && last >= 0) continue

            const share = first / (first - last)
            if (first < 0) start = Math.max(start, share)
            else end = Math.min(end, share)
            if (start >= end) return false
        }
        return true
    }

    /**
     * Returns the middle of the longest straight way along an opening from one
     * crossing to the next.
     * @param {number[][]} ring Ring of the opening.
     * @param {Crossing} from Crossing.
     * @param {Crossing} to Next crossing, or the same one after a whole turn.
     * @returns {number[]}
     */
    static #middleBetween(ring, from, to) {
        const isBehind =
            to.openingSide > from.openingSide ||
            (to.openingSide === from.openingSide &&
                to.openingShare > from.openingShare)
        const count =
            to.openingSide - from.openingSide + (isBehind ? 0 : ring.length)
        const places = [
            [from.x, from.y],
            ...Array.from(
                { length: count },
                (_, step) => ring[(from.openingSide + step + 1) % ring.length]
            ),
            [to.x, to.y]
        ]
        let middle = places[0]
        let longest = -1
        for (let index = 1; index < places.length; index += 1) {
            const [x, y] = places[index - 1]
            const [nextX, nextY] = places[index]
            const length = Math.hypot(nextX - x, nextY - y)
            if (length > longest) {
                longest = length
                middle = [(x + nextX) / 2, (y + nextY) / 2]
            }
        }
        return middle
    }

    /**
     * Sorts loops into areas: counterclockwise ones are outlines, the others
     * are holes in the smallest outline around them.
     * @param {number[][][]} loops Loops.
     * @returns {Area[]}
     */
    static #areasOf(loops) {
        const areas = []
        const holes = []
        for (const loop of loops) {
            const size = PcbAssemblyOpening.doubledArea(loop)
            if (size > 0) areas.push({ outer: loop, holes: [], size })
            else holes.push(loop)
        }
        areas.sort((first, second) => second.size - first.size)
        const indexes =
            holes.length && areas.length > 1
                ? areas.map(
                      ({ outer }) =>
                          new PcbScene3dContourIndex(
                              outer.map(([x, y]) => ({ x, y }))
                          )
                  )
                : null
        for (const hole of holes) {
            const place = indexes
                ? indexes.findLastIndex((index) =>
                      index.containsPoint(...hole[0])
                  )
                : 0
            areas[place]?.holes.push(hole)
        }
        return areas.map(({ outer, holes }) => ({ outer, holes }))
    }

    /**
     * Tells whether a loop is more than a remainder of two edges that lie on
     * each other.
     * @param {number[][]} loop Loop.
     * @param {number} tolerance Tolerance of the openings beside it.
     * @returns {boolean}
     */
    static #isWide(loop, tolerance) {
        let length = 0
        let [lastX, lastY] = loop.at(-1)
        for (const [x, y] of loop) {
            length += Math.hypot(x - lastX, y - lastY)
            lastX = x
            lastY = y
        }
        return (
            Math.abs(PcbAssemblyOpening.doubledArea(loop)) >
            PcbAssemblyAreaCut.#REMAINDER * tolerance * length
        )
    }

    /**
     * Places the corners of a ring on the grid, without corners that repeat.
     * @param {number[][]} ring Corners.
     * @returns {number[][]}
     */
    static #cleaned(ring) {
        const steps = PcbAssemblyAreaCut.#GRID
        return PcbAssemblyMeshUtils.cleanLoop(ring).map(([x, y]) => [
            Math.round(x * steps) / steps,
            Math.round(y * steps) / steps
        ])
    }
}
