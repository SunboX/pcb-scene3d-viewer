// SPDX-FileCopyrightText: 2024 Mapbox
// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: AGPL-3.0-or-later AND ISC

/**
 * Closed rings of linked points and the tests a triangulation needs on them.
 *
 * Ported from earcut 3.0.2 (https://github.com/mapbox/earcut),
 * Copyright (c) 2024, Mapbox, ISC License, see NOTICE.md. All expressions stay
 * as they are there, because their rounding decides the result.
 *
 * @typedef {{ i: number, x: number, y: number, prev: PolygonNode, next: PolygonNode, steiner: boolean, removed: boolean }} PolygonNode
 */
export class PcbScene3dPolygonRing {
    /**
     * Links the points of one contour in the requested direction.
     * @param {ArrayLike<number>} data Flat coordinates.
     * @param {number} start First coordinate of the contour.
     * @param {number} end End of the contour.
     * @param {boolean} clockwise Requested direction.
     * @returns {PolygonNode | undefined} Last point of the ring.
     */
    static link(data, start, end, clockwise) {
        let last
        if (
            clockwise ===
            PcbScene3dPolygonRing.#signedArea(data, start, end) > 0
        ) {
            for (let i = start; i < end; i += 2) {
                last = PcbScene3dPolygonRing.#insert(
                    (i / 2) | 0,
                    data[i],
                    data[i + 1],
                    last
                )
            }
        } else {
            for (let i = end - 2; i >= start; i -= 2) {
                last = PcbScene3dPolygonRing.#insert(
                    (i / 2) | 0,
                    data[i],
                    data[i + 1],
                    last
                )
            }
        }

        if (last && PcbScene3dPolygonRing.equals(last, last.next)) {
            PcbScene3dPolygonRing.remove(last)
            last = last.next
            // A ring of a single point keeps this point.
            last.removed = false
        }
        return last
    }

    /**
     * Connects two points. Points of one ring split it into two rings, points
     * of two rings join these into one.
     * @param {PolygonNode} a First point.
     * @param {PolygonNode} b Second point.
     * @returns {PolygonNode} Copy of the second point on the way back.
     */
    static split(a, b) {
        const a2 = PcbScene3dPolygonRing.#create(a.i, a.x, a.y)
        const b2 = PcbScene3dPolygonRing.#create(b.i, b.x, b.y)
        const an = a.next
        const bp = b.prev

        a.next = b
        b.prev = a
        a2.next = an
        an.prev = a2
        b2.next = a2
        a2.prev = b2
        bp.next = b2
        b2.prev = bp
        return b2
    }

    /**
     * Takes a point out of its ring.
     * @param {PolygonNode} p Point.
     * @returns {void}
     */
    static remove(p) {
        p.next.prev = p.prev
        p.prev.next = p.next
        p.removed = true
    }

    /**
     * Finds the leftmost point of a ring.
     * @param {PolygonNode} start Any point of the ring.
     * @returns {PolygonNode}
     */
    static leftmost(start) {
        let p = start
        let leftmost = start
        do {
            if (p.x < leftmost.x || (p.x === leftmost.x && p.y < leftmost.y)) {
                leftmost = p
            }
            p = p.next
        } while (p !== start)
        return leftmost
    }

    /**
     * Returns twice the signed area of a triangle.
     * @param {PolygonNode} p First corner.
     * @param {PolygonNode} q Second corner.
     * @param {PolygonNode} r Third corner.
     * @returns {number}
     */
    static area(p, q, r) {
        return (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y)
    }

    /**
     * Tells whether two points lie on each other.
     * @param {PolygonNode} p1 First point.
     * @param {PolygonNode} p2 Second point.
     * @returns {boolean}
     */
    static equals(p1, p2) {
        return p1.x === p2.x && p1.y === p2.y
    }

    /**
     * Tells whether a point lies within a triangle or on its border.
     * @param {number} ax First corner.
     * @param {number} ay First corner.
     * @param {number} bx Second corner.
     * @param {number} by Second corner.
     * @param {number} cx Third corner.
     * @param {number} cy Third corner.
     * @param {number} px Point.
     * @param {number} py Point.
     * @returns {boolean}
     */
    static isInTriangle(ax, ay, bx, by, cx, cy, px, py) {
        return (
            (cx - px) * (ay - py) >= (ax - px) * (cy - py) &&
            (ax - px) * (by - py) >= (bx - px) * (ay - py) &&
            (bx - px) * (cy - py) >= (cx - px) * (by - py)
        )
    }

    /**
     * Tells whether a diagonal starts into the inside of its ring.
     * @param {PolygonNode} a Start of the diagonal.
     * @param {PolygonNode} b End of the diagonal.
     * @returns {boolean}
     */
    static isLocallyInside(a, b) {
        return PcbScene3dPolygonRing.area(a.prev, a, a.next) < 0
            ? PcbScene3dPolygonRing.area(a, b, a.next) >= 0 &&
                  PcbScene3dPolygonRing.area(a, a.prev, b) >= 0
            : PcbScene3dPolygonRing.area(a, b, a.prev) < 0 ||
                  PcbScene3dPolygonRing.area(a, a.next, b) < 0
    }

    /**
     * Tells whether a diagonal runs through the inside of its ring only.
     * @param {PolygonNode} a Start of the diagonal.
     * @param {PolygonNode} b End of the diagonal.
     * @returns {boolean}
     */
    static isValidDiagonal(a, b) {
        return (
            a.next.i !== b.i &&
            a.prev.i !== b.i &&
            !PcbScene3dPolygonRing.#crossesRing(a, b) &&
            ((PcbScene3dPolygonRing.isLocallyInside(a, b) &&
                PcbScene3dPolygonRing.isLocallyInside(b, a) &&
                PcbScene3dPolygonRing.#isMiddleInside(a, b) &&
                Boolean(
                    PcbScene3dPolygonRing.area(a.prev, a, b.prev) ||
                    PcbScene3dPolygonRing.area(a, b.prev, b)
                )) ||
                (PcbScene3dPolygonRing.equals(a, b) &&
                    PcbScene3dPolygonRing.area(a.prev, a, a.next) > 0 &&
                    PcbScene3dPolygonRing.area(b.prev, b, b.next) > 0))
        )
    }

    /**
     * Tells whether two segments meet.
     * @param {PolygonNode} p1 Start of the first segment.
     * @param {PolygonNode} q1 End of the first segment.
     * @param {PolygonNode} p2 Start of the second segment.
     * @param {PolygonNode} q2 End of the second segment.
     * @returns {boolean}
     */
    static intersects(p1, q1, p2, q2) {
        const o1 = Math.sign(PcbScene3dPolygonRing.area(p1, q1, p2))
        const o2 = Math.sign(PcbScene3dPolygonRing.area(p1, q1, q2))
        const o3 = Math.sign(PcbScene3dPolygonRing.area(p2, q2, p1))
        const o4 = Math.sign(PcbScene3dPolygonRing.area(p2, q2, q1))

        return (
            (o1 !== o2 && o3 !== o4) ||
            (o1 === 0 && PcbScene3dPolygonRing.#isOnSegment(p1, p2, q1)) ||
            (o2 === 0 && PcbScene3dPolygonRing.#isOnSegment(p1, q2, q1)) ||
            (o3 === 0 && PcbScene3dPolygonRing.#isOnSegment(p2, p1, q2)) ||
            (o4 === 0 && PcbScene3dPolygonRing.#isOnSegment(p2, q1, q2))
        )
    }

    /**
     * Tells whether a point on the line of a segment lies on the segment.
     * @param {PolygonNode} p Start of the segment.
     * @param {PolygonNode} q Point.
     * @param {PolygonNode} r End of the segment.
     * @returns {boolean}
     */
    static #isOnSegment(p, q, r) {
        return (
            q.x <= Math.max(p.x, r.x) &&
            q.x >= Math.min(p.x, r.x) &&
            q.y <= Math.max(p.y, r.y) &&
            q.y >= Math.min(p.y, r.y)
        )
    }

    /**
     * Tells whether a diagonal meets any segment of its ring.
     * @param {PolygonNode} a Start of the diagonal.
     * @param {PolygonNode} b End of the diagonal.
     * @returns {boolean}
     */
    static #crossesRing(a, b) {
        let p = a
        do {
            if (
                p.i !== a.i &&
                p.next.i !== a.i &&
                p.i !== b.i &&
                p.next.i !== b.i &&
                PcbScene3dPolygonRing.intersects(p, p.next, a, b)
            ) {
                return true
            }
            p = p.next
        } while (p !== a)
        return false
    }

    /**
     * Tells whether the middle of a diagonal lies within its ring.
     * @param {PolygonNode} a Start of the diagonal.
     * @param {PolygonNode} b End of the diagonal.
     * @returns {boolean}
     */
    static #isMiddleInside(a, b) {
        let p = a
        let inside = false
        const px = (a.x + b.x) / 2
        const py = (a.y + b.y) / 2
        do {
            if (
                p.y > py !== p.next.y > py &&
                p.next.y !== p.y &&
                px < ((p.next.x - p.x) * (py - p.y)) / (p.next.y - p.y) + p.x
            ) {
                inside = !inside
            }
            p = p.next
        } while (p !== a)
        return inside
    }

    /**
     * Adds a point behind the last one of a ring.
     * @param {number} i Index of the point.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @param {PolygonNode | undefined} last Last point so far.
     * @returns {PolygonNode}
     */
    static #insert(i, x, y, last) {
        const p = PcbScene3dPolygonRing.#create(i, x, y)
        if (!last) {
            p.prev = p
            p.next = p
        } else {
            p.next = last.next
            p.prev = last
            last.next.prev = p
            last.next = p
        }
        return p
    }

    /**
     * Creates an unlinked point.
     * @param {number} i Index of the point.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @returns {PolygonNode}
     */
    static #create(i, x, y) {
        return {
            i,
            x,
            y,
            prev: null,
            next: null,
            steiner: false,
            removed: false
        }
    }

    /**
     * Returns twice the signed area of a contour.
     * @param {ArrayLike<number>} data Flat coordinates.
     * @param {number} start First coordinate of the contour.
     * @param {number} end End of the contour.
     * @returns {number}
     */
    static #signedArea(data, start, end) {
        let sum = 0
        for (let i = start, j = end - 2; i < end; i += 2) {
            sum += (data[j] - data[i]) * (data[i + 1] + data[j + 1])
            j = i
        }
        return sum
    }
}
