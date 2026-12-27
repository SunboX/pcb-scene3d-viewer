import polygonClipping from 'polygon-clipping'
import { PcbScene3dAabbIndex } from './PcbScene3dAabbIndex.mjs'
import { PcbScene3dPolygonOverlap } from './PcbScene3dPolygonOverlap.mjs'

/**
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ points?: Point[], path?: { getPoints: (segments: number) => Point[] }, isCircular?: boolean, centerX?: number, centerY?: number, radius?: number }} Hole
 * Hole with its points, or with a path that has them.
 */

/**
 * Finds holes that overlap each other and joins them into their exact area.
 *
 * A triangulator expects holes that keep apart. Where they overlap, such as the
 * drills of a row or the slots of a milled way, it fills parts of them again.
 */
export class PcbScene3dHoleUnion {
    /**
     * Steps per mil of the grids that points are placed on. Slots that meet end
     * in almost the same points, which the union cannot tell apart safely. On a
     * grid they are the same.
     */
    static #GRIDS = [1024, 256, 64]
    /** Number of segments per curve, as for the holes of a board. */
    static #CURVE_SEGMENTS = 8
    static #EPSILON = 0.001
    /** @type {WeakMap<object, Point[]>} */
    static #pathPoints = new WeakMap()

    /**
     * Sorts holes into groups that overlap or touch each other.
     * @param {Hole[]} holes Holes.
     * @returns {Hole[][]} Groups in the order of their first holes. A hole that keeps apart is a group of its own.
     */
    static groups(holes) {
        const entries = holes.map((hole, index) => ({
            index,
            bounds: PcbScene3dHoleUnion.#boundsOf(hole)
        }))
        const boundsIndex = new PcbScene3dAabbIndex(entries, {
            resolveBounds: ({ bounds }) => bounds
        })
        const parents = holes.map((_, index) => index)
        const rootOf = (index) => {
            let root = index
            while (parents[root] !== root) {
                parents[root] = parents[parents[root]]
                root = parents[root]
            }
            return root
        }

        for (const { index, bounds } of entries) {
            for (const other of boundsIndex.query(bounds, {
                epsilon: PcbScene3dHoleUnion.#EPSILON
            })) {
                if (other.index <= index) continue
                const [first, second] = [rootOf(index), rootOf(other.index)]
                if (
                    first !== second &&
                    PcbScene3dHoleUnion.#overlap(
                        holes[index],
                        holes[other.index]
                    )
                ) {
                    parents[Math.max(first, second)] = Math.min(first, second)
                }
            }
        }

        const groups = new Map()
        holes.forEach((hole, index) => {
            const root = rootOf(index)
            if (groups.has(root)) groups.get(root).push(hole)
            else groups.set(root, [hole])
        })
        return [...groups.values()]
    }

    /**
     * Joins holes into their exact area.
     * @param {Hole[]} holes Holes.
     * @returns {Point[][][] | null} Polygons, each an outer ring followed by the rings of its islands, or `null` if they cannot be joined.
     */
    static join(holes) {
        return PcbScene3dHoleUnion.#combineHoles('union', holes)
    }

    /**
     * Cuts holes out of an outline.
     * @param {Point[]} outline Outline.
     * @param {Hole[]} holes Holes, which may overlap each other and the outline.
     * @returns {Point[][][] | null} What is left, each an outer ring followed by the rings of its holes, or `null` if they cannot be cut.
     */
    static cut(outline, holes) {
        return PcbScene3dHoleUnion.#combineHoles('difference', [
            { points: outline },
            ...holes
        ])
    }

    /**
     * Combines areas on a grid.
     * @param {'union' | 'difference' | 'intersection'} operation Operation.
     * @param {number[][][][][]} areas Areas, each a list of polygons, which consist of an outer ring and the rings of their holes.
     * @returns {number[][][][] | null} Polygons with closed rings, or `null` if the areas cannot be combined.
     */
    static combine(operation, areas) {
        for (const steps of PcbScene3dHoleUnion.#GRIDS) {
            const snap = (value) => Math.round(value * steps) / steps
            try {
                return polygonClipping[operation](
                    ...areas.map((polygons) =>
                        polygons.map((rings) =>
                            rings.map((ring) =>
                                ring.map(([x, y]) => [snap(x), snap(y)])
                            )
                        )
                    )
                )
            } catch {
                // A coarser grid joins the points that were too close.
            }
        }
        return null
    }

    /**
     * Returns the points of a hole.
     * @param {Hole} hole Hole.
     * @returns {Point[]}
     */
    static pointsOf(hole) {
        if (hole.points) return hole.points
        const known = PcbScene3dHoleUnion.#pathPoints.get(hole.path)
        if (known) return known

        const points = hole.path.getPoints(PcbScene3dHoleUnion.#CURVE_SEGMENTS)
        PcbScene3dHoleUnion.#pathPoints.set(hole.path, points)
        return points
    }

    /**
     * Combines the areas of holes.
     * @param {'union' | 'difference'} operation Operation.
     * @param {Hole[]} holes Holes.
     * @returns {Point[][][] | null}
     */
    static #combineHoles(operation, holes) {
        const polygons = PcbScene3dHoleUnion.combine(
            operation,
            holes.map((hole) => [
                [PcbScene3dHoleUnion.pointsOf(hole).map(({ x, y }) => [x, y])]
            ])
        )
        return (
            polygons &&
            polygons.map((rings) =>
                rings.map((ring) =>
                    // The last point repeats the first one.
                    ring.slice(0, -1).map(([x, y]) => ({ x, y }))
                )
            )
        )
    }

    /**
     * Tells whether two holes overlap or touch each other.
     * @param {Hole} first Hole.
     * @param {Hole} second Other hole.
     * @returns {boolean}
     */
    static #overlap(first, second) {
        if (first.isCircular && second.isCircular) {
            return (
                Math.hypot(
                    first.centerX - second.centerX,
                    first.centerY - second.centerY
                ) <=
                first.radius + second.radius + PcbScene3dHoleUnion.#EPSILON
            )
        }

        return PcbScene3dPolygonOverlap.overlap(
            PcbScene3dHoleUnion.pointsOf(first),
            PcbScene3dHoleUnion.pointsOf(second),
            PcbScene3dHoleUnion.#EPSILON
        )
    }

    /**
     * Returns the bounds of a hole.
     * @param {Hole} hole Hole.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static #boundsOf(hole) {
        if (!hole.isCircular) {
            return PcbScene3dPolygonOverlap.bounds(
                PcbScene3dHoleUnion.pointsOf(hole)
            )
        }

        const { centerX, centerY, radius } = hole
        return {
            minX: centerX - radius,
            maxX: centerX + radius,
            minY: centerY - radius,
            maxY: centerY + radius
        }
    }
}
