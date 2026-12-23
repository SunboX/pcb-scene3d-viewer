// SPDX-FileCopyrightText: 2024 Mapbox
// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: AGPL-3.0-or-later AND ISC

import { PcbScene3dPolygonGrid } from './PcbScene3dPolygonGrid.mjs'
import { PcbScene3dPolygonRing } from './PcbScene3dPolygonRing.mjs'

/**
 * Finds the point of a polygon that a hole gets connected to. The search by
 * David Eberly walks the whole ring for every hole. This one looks into the
 * rows and cells around the hole only and comes to the same point.
 *
 * The tests for points and corners come from earcut 3.0.2
 * (https://github.com/mapbox/earcut), Copyright (c) 2024, Mapbox, ISC License,
 * see NOTICE.md.
 *
 * @typedef {import('./PcbScene3dPolygonRing.mjs').PolygonNode} PolygonNode
 */
export class PcbScene3dPolygonBridgeIndex {
    /** @type {PcbScene3dPolygonGrid} */
    #grid
    /** @type {PolygonNode[][]} Edges by row, each named by its first point. */
    #rows
    #isOutdated = false

    /**
     * Creates an index over the points of the outer ring.
     * @param {PolygonNode} outer Any point of the ring.
     * @param {number} pointCount Number of all points with those of the holes.
     */
    constructor(outer, pointCount) {
        this.#grid = new PcbScene3dPolygonGrid(outer, pointCount)
        this.#rows = Array.from({ length: this.#grid.side }, () => [])
        let p = outer
        do {
            this.#addEdge(p)
            p = p.next
        } while (p !== outer)
    }

    /**
     * Tells whether the ring changed in a way that the index cannot follow.
     * @returns {boolean}
     */
    get isOutdated() {
        return this.#isOutdated
    }

    /**
     * Takes over a hole that was just connected to the ring.
     * @param {PolygonNode} bridge Point of the ring.
     * @param {PolygonNode} hole Point of the hole.
     * @param {PolygonNode} wayBack Copy of the hole point on the way back.
     * @returns {void}
     */
    addHole(bridge, hole, wayBack) {
        this.#addEdge(bridge)
        const end = wayBack.next.next
        for (let p = hole; p !== end; p = p.next) {
            this.#grid.add(p)
            this.#addEdge(p)
        }
    }

    /**
     * Takes a point out of the ring. Taking out a point that is no longer
     * linked from its ring can bring back points that were removed before.
     * @param {PolygonNode} p Point.
     * @returns {void}
     */
    remove(p) {
        this.#isOutdated ||= p.removed || p.prev.next !== p
        PcbScene3dPolygonRing.remove(p)
        this.#addEdge(p.prev)
    }

    /**
     * Finds the point of the ring that sees the leftmost point of a hole.
     * @param {PolygonNode} hole Leftmost point of the hole.
     * @param {PolygonNode} outerNode Point where a walk along the ring starts.
     * @returns {PolygonNode | null | undefined} Point, null without one, or undefined when only the walk along the ring can decide.
     */
    findBridge(hole, outerNode) {
        const isOccupied = this.#grid
            .pointsIn(this.#grid.rowOf(hole.y), this.#grid.columnOf(hole.x))
            .some((p) => PcbScene3dPolygonRing.equals(p, hole))
        if (isOccupied) return undefined

        const hit = this.#edgeLeftOf(hole, outerNode)
        if (!hit) return hit

        const { edge, x } = hit
        const corner = edge.x < edge.next.x ? edge : edge.next
        return x === hole.x ? corner : this.#nearestInside(hole, corner, x)
    }

    /**
     * Finds the edge that a ray from the hole to the left meets first.
     * @param {PolygonNode} hole Leftmost point of the hole.
     * @param {PolygonNode} outerNode Point where a walk along the ring starts.
     * @returns {{ edge: PolygonNode, x: number } | null | undefined} Edge and meeting point, null without one, or undefined when the order of several edges decides.
     */
    #edgeLeftOf(hole, outerNode) {
        const row = this.#grid.rowOf(hole.y)
        const edges = this.#rows[row]
        let qx = -Infinity
        let edge = null
        let second = null
        let isUnclear = false
        let kept = 0

        for (const p of edges) {
            if (!this.#coversRow(p, row)) continue
            edges[kept++] = p
            if (hole.y > p.y || hole.y < p.next.y) continue

            const x =
                p.x + ((hole.y - p.y) * (p.next.x - p.x)) / (p.next.y - p.y)
            if (!(x <= hole.x) || x < qx || p === edge || p === second) {
                continue
            }
            if (x > qx) {
                qx = x
                edge = p
                second = null
                isUnclear = false
            } else if (second) {
                isUnclear = true
            } else {
                second = p
            }
        }
        edges.length = kept

        if (isUnclear || (second && qx === hole.x)) return undefined
        if (!second) return edge && { edge, x: qx }

        // Two edges that follow each other meet the ray in their common point.
        // The walk along the ring takes the one it comes to first.
        const [first, last] =
            edge.next === second ? [edge, second] : [second, edge]
        if (first.next !== last) return undefined
        return { edge: last === outerNode ? last : first, x: qx }
    }

    /**
     * Finds the point within the triangle of hole, meeting point, and corner
     * that lies closest to the direction of the ray.
     * @param {PolygonNode} hole Leftmost point of the hole.
     * @param {PolygonNode} corner Left end of the edge that the ray meets.
     * @param {number} qx X coordinate of the meeting point.
     * @returns {PolygonNode | undefined} Point, or undefined when the order of several points decides.
     */
    #nearestInside(hole, corner, qx) {
        const { x: hx, y: hy } = hole
        const { x: mx, y: my } = corner
        const ax = hy < my ? hx : qx
        const cx = hy < my ? qx : hx
        let nearest = corner
        let tanMin = Infinity
        let isUnclear = false

        this.#grid.someAround(hole, corner, { x: qx, y: hy }, (p) => {
            if (
                hx <= p.x ||
                p.x < mx ||
                !PcbScene3dPolygonRing.isInTriangle(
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
                return false
            }

            const tan = Math.abs(hy - p.y) / (hx - p.x)
            if (tan < tanMin || (tan === tanMin && p.x >= nearest.x)) {
                if (PcbScene3dPolygonRing.isLocallyInside(p, hole)) {
                    isUnclear = tan === tanMin && p.x === nearest.x
                    nearest = p
                    tanMin = tan
                }
            }
            return false
        })
        return isUnclear ? undefined : nearest
    }

    /**
     * Adds the edge behind a point to all rows it runs through. Only edges
     * that run down are ever met from within the polygon.
     * @param {PolygonNode} p Start of the edge.
     * @returns {void}
     */
    #addEdge(p) {
        if (p.next.y >= p.y) return

        const last = this.#grid.rowOf(p.y)
        for (let row = this.#grid.rowOf(p.next.y); row <= last; row += 1) {
            this.#rows[row].push(p)
        }
    }

    /**
     * Tells whether the edge behind a point still runs down through a row.
     * @param {PolygonNode} p Start of the edge.
     * @param {number} row Row.
     * @returns {boolean}
     */
    #coversRow(p, row) {
        return (
            !p.removed &&
            p.next.y < p.y &&
            this.#grid.rowOf(p.next.y) <= row &&
            this.#grid.rowOf(p.y) >= row
        )
    }
}
