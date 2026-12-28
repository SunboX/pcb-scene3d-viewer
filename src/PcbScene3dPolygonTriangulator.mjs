// SPDX-FileCopyrightText: 2024 Mapbox
// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: AGPL-3.0-or-later AND ISC

import { PcbScene3dPolygonBridgeIndex } from './PcbScene3dPolygonBridgeIndex.mjs'
import { PcbScene3dPolygonGrid } from './PcbScene3dPolygonGrid.mjs'
import { PcbScene3dPolygonRing } from './PcbScene3dPolygonRing.mjs'

/**
 * Splits a polygon with holes into the same triangles as three.js does.
 *
 * Ported from earcut 3.0.2 (https://github.com/mapbox/earcut),
 * Copyright (c) 2024, Mapbox, ISC License, see NOTICE.md. The original walks
 * along the whole outline for every hole, which takes seconds for a board with
 * thousands of drills. Here an index finds the same points.
 *
 * The triangles differ only where holes reach outside of the bounds of the
 * outline. The original sorts points by their place within these bounds, so it
 * can overlook one from outside that lies in the way of a triangle.
 *
 * @typedef {import('./PcbScene3dPolygonRing.mjs').PolygonNode} PolygonNode
 */
export class PcbScene3dPolygonTriangulator {
    static #MIN_POINTS_FOR_GRID = 80

    /** @type {number[]} */
    #triangles = []
    #hasManyPoints = false

    /**
     * Triangulates a polygon.
     * @param {ArrayLike<number>} coordinates Flat coordinates, first those of the outline, then those of the holes.
     * @param {number[]} holeStarts Index of the first point of each hole.
     * @returns {number[]} Point indices, three per triangle.
     */
    static triangulate(coordinates, holeStarts) {
        const triangulator = new PcbScene3dPolygonTriangulator()
        triangulator.#run(coordinates, holeStarts)
        return triangulator.#triangles
    }

    /**
     * Triangulates a polygon.
     * @param {ArrayLike<number>} data Flat coordinates.
     * @param {number[]} holeStarts Index of the first point of each hole.
     * @returns {void}
     */
    #run(data, holeStarts) {
        const outerEnd = holeStarts.length ? holeStarts[0] * 2 : data.length
        const outer = PcbScene3dPolygonRing.link(data, 0, outerEnd, true)
        if (!outer || outer.next === outer.prev) return

        this.#hasManyPoints =
            data.length / 2 > PcbScene3dPolygonTriangulator.#MIN_POINTS_FOR_GRID

        const ring = holeStarts.length
            ? PcbScene3dPolygonTriangulator.#joinHoles(data, holeStarts, outer)
            : outer
        this.#cutEars(ring, 0)
    }

    /**
     * Connects all holes with the outline, from left to right.
     * @param {ArrayLike<number>} data Flat coordinates.
     * @param {number[]} holeStarts Index of the first point of each hole.
     * @param {PolygonNode} outer Point of the outline.
     * @returns {PolygonNode} Point of the ring that has no holes any more.
     */
    static #joinHoles(data, holeStarts, outer) {
        const holes = holeStarts.map((holeStart, hole) => {
            const end =
                hole < holeStarts.length - 1
                    ? holeStarts[hole + 1] * 2
                    : data.length
            const list = PcbScene3dPolygonRing.link(
                data,
                holeStart * 2,
                end,
                false
            )
            if (list === list.next) list.steiner = true
            return PcbScene3dPolygonRing.leftmost(list)
        })
        holes.sort(PcbScene3dPolygonTriangulator.#compareHoles)

        const pointCount = data.length / 2
        let index = new PcbScene3dPolygonBridgeIndex(outer, pointCount)
        let ring = outer
        for (const hole of holes) {
            const found = index.findBridge(hole, ring)
            const bridge =
                found === undefined
                    ? PcbScene3dPolygonTriangulator.#walkToBridge(hole, ring)
                    : found
            if (!bridge) continue

            const wayBack = PcbScene3dPolygonRing.split(bridge, hole)
            index.addHole(bridge, hole, wayBack)
            PcbScene3dPolygonTriangulator.#dropFlatPoints(
                wayBack,
                wayBack.next,
                index
            )
            ring = PcbScene3dPolygonTriangulator.#dropFlatPoints(
                bridge,
                bridge.next,
                index
            )
            if (index.isOutdated) {
                index = new PcbScene3dPolygonBridgeIndex(ring, pointCount)
            }
        }
        return ring
    }

    /**
     * Orders holes from left to right. Holes that meet in their leftmost point
     * follow each other counterclockwise.
     * @param {PolygonNode} a Leftmost point of the first hole.
     * @param {PolygonNode} b Leftmost point of the second hole.
     * @returns {number}
     */
    static #compareHoles(a, b) {
        const result = a.x - b.x || a.y - b.y
        if (result !== 0) return result

        const aSlope = (a.next.y - a.y) / (a.next.x - a.x)
        const bSlope = (b.next.y - b.y) / (b.next.x - b.x)
        return aSlope - bSlope
    }

    /**
     * Finds the point of the ring that a hole gets connected to by walking
     * along the ring (David Eberly's algorithm).
     * @param {PolygonNode} hole Leftmost point of the hole.
     * @param {PolygonNode} outerNode Point where the walk starts.
     * @returns {PolygonNode | null}
     */
    static #walkToBridge(hole, outerNode) {
        const { x: hx, y: hy } = hole
        let p = outerNode
        let qx = -Infinity
        let corner = null

        if (PcbScene3dPolygonRing.equals(hole, p)) return p
        do {
            if (PcbScene3dPolygonRing.equals(hole, p.next)) return p.next
            if (hy <= p.y && hy >= p.next.y && p.next.y !== p.y) {
                const x =
                    p.x + ((hy - p.y) * (p.next.x - p.x)) / (p.next.y - p.y)
                if (x <= hx && x > qx) {
                    qx = x
                    corner = p.x < p.next.x ? p : p.next
                    if (x === hx) return corner
                }
            }
            p = p.next
        } while (p !== outerNode)

        return (
            corner &&
            PcbScene3dPolygonTriangulator.#walkToNearest(hole, corner, qx)
        )
    }

    /**
     * Finds the point within the triangle of hole, meeting point, and corner
     * that lies closest to the direction of the ray.
     * @param {PolygonNode} hole Leftmost point of the hole.
     * @param {PolygonNode} corner Left end of the edge that the ray meets.
     * @param {number} qx X coordinate of the meeting point.
     * @returns {PolygonNode}
     */
    static #walkToNearest(hole, corner, qx) {
        const { x: hx, y: hy } = hole
        const { x: mx, y: my } = corner
        const ax = hy < my ? hx : qx
        const cx = hy < my ? qx : hx
        let nearest = corner
        let tanMin = Infinity
        let p = corner
        do {
            if (
                hx > p.x &&
                p.x >= mx &&
                PcbScene3dPolygonRing.isInTriangle(
                    ax,
                    hy,
                    mx,
                    my,
                    cx,
                    hy,
                    p.x,
                    p.y
                )
            ) {
                const tan = Math.abs(hy - p.y) / (hx - p.x)
                if (
                    PcbScene3dPolygonRing.isLocallyInside(p, hole) &&
                    (tan < tanMin ||
                        (tan === tanMin &&
                            (p.x > nearest.x ||
                                (p.x === nearest.x &&
                                    PcbScene3dPolygonTriangulator.#containsSector(
                                        nearest,
                                        p
                                    )))))
                ) {
                    nearest = p
                    tanMin = tan
                }
            }
            p = p.next
        } while (p !== corner)
        return nearest
    }

    /**
     * Tells whether the corner at one point contains the corner at another
     * point with the same coordinates.
     * @param {PolygonNode} m First point.
     * @param {PolygonNode} p Second point.
     * @returns {boolean}
     */
    static #containsSector(m, p) {
        return (
            PcbScene3dPolygonRing.area(m.prev, m, p.prev) < 0 &&
            PcbScene3dPolygonRing.area(p.next, m, m.next) < 0
        )
    }

    /**
     * Drops repeated points and points on a straight line.
     * @param {PolygonNode} start First point to look at.
     * @param {PolygonNode} [end] Point to stop at.
     * @param {{ remove: (point: PolygonNode) => void }} [ring] Index that follows the changes.
     * @returns {PolygonNode}
     */
    static #dropFlatPoints(start, end = start, ring = PcbScene3dPolygonRing) {
        let p = start
        let last = end
        let again
        do {
            again = false
            if (
                !p.steiner &&
                (PcbScene3dPolygonRing.equals(p, p.next) ||
                    PcbScene3dPolygonRing.area(p.prev, p, p.next) === 0)
            ) {
                ring.remove(p)
                p = last = p.prev
                if (p === p.next) break
                again = true
            } else {
                p = p.next
            }
        } while (again || p !== last)
        return last
    }

    /**
     * Only flat or reflex corners can block an ear. Check the current ring,
     * including any bridges to holes, before building a spatial index.
     * @param {PolygonNode} start Any point on the ring.
     * @returns {boolean} Whether every corner turns strictly outwards.
     */
    static #allCornersConvex(start) {
        let p = start
        do {
            if (!(PcbScene3dPolygonRing.area(p.prev, p, p.next) < 0))
                return false
            p = p.next
        } while (p !== start)
        return true
    }

    /**
     * Cuts off one ear of the ring after the other.
     * @param {PolygonNode} start Point of the ring.
     * @param {number} pass Number of tries to repair the ring so far.
     * @param {PcbScene3dPolygonGrid | null} [grid] Points of the ring, if there are many.
     * @returns {void}
     */
    #cutEars(start, pass, grid) {
        let ear = start
        let stop = ear
        let unblocked =
            this.#hasManyPoints &&
            !pass &&
            PcbScene3dPolygonTriangulator.#allCornersConvex(start)
        while (ear.prev !== ear.next) {
            if (this.#hasManyPoints && !grid && !unblocked) {
                grid = this.#createGrid(ear)
            }
            const { prev, next } = ear
            if (unblocked || PcbScene3dPolygonTriangulator.#isEar(ear, grid)) {
                this.#triangles.push(prev.i, ear.i, next.i)
                PcbScene3dPolygonRing.remove(ear)

                // Only these two turns changed. Even a self-crossing ring
                // can start with strictly convex turns and then lose one.
                if (unblocked) {
                    unblocked =
                        PcbScene3dPolygonRing.area(prev.prev, prev, next) < 0 &&
                        PcbScene3dPolygonRing.area(prev, next, next.next) < 0
                }

                // Skipping the next point leads to fewer thin triangles.
                ear = next.next
                stop = next.next
                continue
            }

            ear = next
            if (ear === stop) {
                this.#repair(ear, pass, grid)
                break
            }
        }
    }

    /**
     * Goes on with a ring that has no ears left.
     * @param {PolygonNode} ear Point of the ring.
     * @param {number} pass Number of tries to repair the ring so far.
     * @param {PcbScene3dPolygonGrid | null} grid Points of the ring, if there are many.
     * @returns {void}
     */
    #repair(ear, pass, grid) {
        if (!pass) {
            this.#cutEars(
                PcbScene3dPolygonTriangulator.#dropFlatPoints(ear),
                1,
                grid
            )
        } else if (pass === 1) {
            this.#cutEars(
                this.#cutCrossings(
                    PcbScene3dPolygonTriangulator.#dropFlatPoints(ear)
                ),
                2,
                grid
            )
        } else if (pass === 2) {
            this.#cutInTwo(ear)
        }
    }

    /**
     * Creates a grid for the points of a ring.
     * @param {PolygonNode} start Point of the ring.
     * @returns {PcbScene3dPolygonGrid} Grid for the remaining corners.
     */
    #createGrid(start) {
        let count = 0
        let p = start
        do {
            count += 1
            p = p.next
        } while (p !== start)
        return new PcbScene3dPolygonGrid(start, count)
    }

    /**
     * Tells whether a point and its neighbors form a triangle without any
     * other point inside.
     * @param {PolygonNode} ear Point.
     * @param {PcbScene3dPolygonGrid | null} grid Points of the ring, if there are many.
     * @returns {boolean}
     */
    static #isEar(ear, grid) {
        const { prev: a, next: c } = ear
        if (PcbScene3dPolygonRing.area(a, ear, c) >= 0) return false

        const x0 = Math.min(a.x, ear.x, c.x)
        const y0 = Math.min(a.y, ear.y, c.y)
        const x1 = Math.max(a.x, ear.x, c.x)
        const y1 = Math.max(a.y, ear.y, c.y)
        const blocks = (p) =>
            p.x >= x0 &&
            p.x <= x1 &&
            p.y >= y0 &&
            p.y <= y1 &&
            p !== a &&
            p !== c &&
            PcbScene3dPolygonTriangulator.#blocksEar(p, a, ear, c)
        if (grid) return !grid.someAround(a, ear, c, blocks)

        for (let p = c.next; p !== a; p = p.next) {
            if (blocks(p)) return false
        }
        return true
    }

    /**
     * Tells whether a point keeps a triangle from being cut off.
     * @param {PolygonNode} p Point.
     * @param {PolygonNode} a First corner of the triangle.
     * @param {PolygonNode} b Second corner of the triangle.
     * @param {PolygonNode} c Third corner of the triangle.
     * @returns {boolean}
     */
    static #blocksEar(p, a, b, c) {
        return (
            !(a.x === p.x && a.y === p.y) &&
            PcbScene3dPolygonRing.isInTriangle(
                a.x,
                a.y,
                b.x,
                b.y,
                c.x,
                c.y,
                p.x,
                p.y
            ) &&
            PcbScene3dPolygonRing.area(p.prev, p, p.next) >= 0
        )
    }

    /**
     * Cuts off small places where the ring crosses itself.
     * @param {PolygonNode} first Point of the ring.
     * @returns {PolygonNode}
     */
    #cutCrossings(first) {
        let start = first
        let p = first
        do {
            const a = p.prev
            const b = p.next.next
            if (
                !PcbScene3dPolygonRing.equals(a, b) &&
                PcbScene3dPolygonRing.intersects(a, p, p.next, b) &&
                PcbScene3dPolygonRing.isLocallyInside(a, b) &&
                PcbScene3dPolygonRing.isLocallyInside(b, a)
            ) {
                this.#triangles.push(a.i, p.i, b.i)
                PcbScene3dPolygonRing.remove(p)
                PcbScene3dPolygonRing.remove(p.next)
                p = start = b
            }
            p = p.next
        } while (p !== start)
        return PcbScene3dPolygonTriangulator.#dropFlatPoints(p)
    }

    /**
     * Cuts a ring into two along the first valid diagonal.
     * @param {PolygonNode} start Point of the ring.
     * @returns {void}
     */
    #cutInTwo(start) {
        let a = start
        do {
            for (let b = a.next.next; b !== a.prev; b = b.next) {
                if (
                    a.i === b.i ||
                    !PcbScene3dPolygonRing.isValidDiagonal(a, b)
                ) {
                    continue
                }

                const c = PcbScene3dPolygonRing.split(a, b)
                const first = PcbScene3dPolygonTriangulator.#dropFlatPoints(
                    a,
                    a.next
                )
                const second = PcbScene3dPolygonTriangulator.#dropFlatPoints(
                    c,
                    c.next
                )
                this.#cutEars(first, 0)
                this.#cutEars(second, 0)
                return
            }
            a = a.next
        } while (a !== start)
    }
}
