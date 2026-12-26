import earcut from 'earcut'
import { PcbScene3dCutoutCircleDetector } from './PcbScene3dCutoutCircleDetector.mjs'

/**
 * Prepares convex vertical prisms for copper occlusion subtraction. Each plane
 * knows from where to where its edge of the outline runs, measured along the
 * direction that is a quarter turn to the left of the plane's normal.
 */
export class PcbScene3dCopperOcclusionPlanes {
    /** Numbers per plane: x and y of its normal, its offset, and the ends of its edge. */
    static PLANE_LENGTH = 5
    /** Deepest dent in mil that an outline loses, about one micrometer. */
    static #MAX_DENT = 0.05

    /**
     * Decomposes simple concave contours while retaining convex contours whole.
     * @param {{ x: number, y: number }[][]} cutouts Occlusion contours.
     * @param {{ preserveContours?: boolean }} [options] Keep the original edges when two materials meet.
     * @returns {{ planes: Float64Array, bounds: object }[]} Convex prisms with bounds and the numbers of their inward half planes.
     */
    static prepare(cutouts, { preserveContours = false } = {}) {
        const result = []
        for (const cutout of cutouts) {
            const points = []
            for (const point of Array.isArray(cutout) ? cutout : []) {
                const x = Number(point?.x || 0)
                const y = Number(point?.y || 0)
                const previous = points[points.length - 1]
                if (
                    Number.isFinite(x) &&
                    Number.isFinite(y) &&
                    (!previous || x !== previous.x || y !== previous.y)
                ) {
                    points.push({ x, y })
                }
            }
            if (
                points.length > 1 &&
                points[0].x === points.at(-1).x &&
                points[0].y === points.at(-1).y
            )
                points.pop()
            if (points.length < 3) continue
            const circle =
                !preserveContours &&
                PcbScene3dCutoutCircleDetector.resolve(points)
            if (circle) {
                result.push(this.#circle(circle, points.length))
                continue
            }
            const convex = this.#isConvex(points)
                ? points
                : !preserveContours && this.#withoutDents(points)
            if (convex) {
                result.push(this.#polygon(convex))
                continue
            }
            const indices = earcut(points.flatMap(({ x, y }) => [x, y]))
            for (let i = 0; i < indices.length; i += 3) {
                result.push(
                    this.#polygon([
                        points[indices[i]],
                        points[indices[i + 1]],
                        points[indices[i + 2]]
                    ])
                )
            }
        }
        return result.filter(
            ({ planes }) => planes.length >= 3 * this.PLANE_LENGTH
        )
    }

    /**
     * Checks turn orientation, including collinear vertices.
     * @param {object[]} points Contour vertices.
     * @returns {boolean} Whether the contour is convex.
     */
    static #isConvex(points) {
        let direction = 0
        for (let i = 0; i < points.length; i += 1) {
            const a = points[i],
                b = points[(i + 1) % points.length],
                c = points[(i + 2) % points.length]
            const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
            if (cross === 0) continue
            if (direction && Math.sign(cross) !== direction) return false
            direction = Math.sign(cross)
        }
        return direction !== 0
    }

    /**
     * Straightens an outline that is convex apart from tiny dents. Files round
     * their coordinates, and where an edge meets a round corner that bends the
     * outline inward by less than anybody can see. It would fall into many thin
     * triangles otherwise.
     * @param {object[]} points Contour vertices.
     * @returns {object[] | null} Convex contour, or null for real notches.
     */
    static #withoutDents(points) {
        const direction = this.#direction(points)
        if (!direction) return null

        // The leftmost corner surely belongs to the convex outline.
        let first = 0
        for (let i = 1; i < points.length; i += 1) {
            if (points[i].x < points[first].x) first = i
        }
        const around = (index) => points[(first + index) % points.length]
        const kept = [0]
        for (let i = 1; i <= points.length; i += 1) {
            while (
                kept.length > 1 &&
                direction *
                    this.#turn(
                        around(kept.at(-2)),
                        around(kept.at(-1)),
                        around(i)
                    ) <=
                    0
            ) {
                kept.pop()
            }
            kept.push(i)
        }
        if (kept.length < 4) return null

        for (let i = 1; i < kept.length; i += 1) {
            const a = around(kept[i - 1])
            const b = around(kept[i])
            const x = b.x - a.x
            const y = b.y - a.y
            const length = Math.sqrt(x * x + y * y)
            for (let left = kept[i - 1] + 1; left < kept[i]; left += 1) {
                const point = around(left)
                const depth = (direction * this.#turn(a, b, point)) / length
                const place = x * (point.x - a.x) + y * (point.y - a.y)
                if (
                    !(Math.abs(depth) <= this.#MAX_DENT) ||
                    place < 0 ||
                    place > length * length
                ) {
                    return null
                }
            }
        }
        return kept.slice(1).map((index) => around(index))
    }

    /**
     * Measures how far a path turns at its middle one of three points.
     * @param {{ x: number, y: number }} a First point.
     * @param {{ x: number, y: number }} b Second point.
     * @param {{ x: number, y: number }} c Third point.
     * @returns {number} Double area between them, positive for a turn to the left.
     */
    static #turn(a, b, c) {
        return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
    }

    /**
     * Resolves the winding of a contour.
     * @param {object[]} points Contour vertices.
     * @returns {number} One for counter-clockwise, minus one for clockwise.
     */
    static #direction(points) {
        let area = 0
        const origin = points[0]
        for (let i = 1; i + 1 < points.length; i += 1) {
            area +=
                (points[i].x - origin.x) * (points[i + 1].y - origin.y) -
                (points[i].y - origin.y) * (points[i + 1].x - origin.x)
        }
        return Math.sign(area)
    }

    /**
     * Builds normalized inward half planes for either contour winding.
     * @param {object[]} points Convex contour vertices.
     * @returns {object} Prepared prism.
     */
    static #polygon(points) {
        const direction = this.#direction(points)
        const planes = new Float64Array(points.length * this.PLANE_LENGTH)
        let end = 0
        const bounds = {
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity
        }
        for (let i = 0; i < points.length; i += 1) {
            const a = points[i],
                b = points[(i + 1) % points.length]
            const length = Math.hypot(b.x - a.x, b.y - a.y)
            if (length && direction) {
                const x = (direction * (a.y - b.y)) / length
                const y = (direction * (b.x - a.x)) / length
                const first = x * a.y - y * a.x
                const last = x * b.y - y * b.x
                planes[end] = x
                planes[end + 1] = y
                planes[end + 2] = x * a.x + y * a.y
                planes[end + 3] = Math.min(first, last)
                planes[end + 4] = Math.max(first, last)
                end += this.PLANE_LENGTH
            }
            bounds.minX = Math.min(bounds.minX, a.x)
            bounds.maxX = Math.max(bounds.maxX, a.x)
            bounds.minY = Math.min(bounds.minY, a.y)
            bounds.maxY = Math.max(bounds.maxY, a.y)
        }
        return { planes: planes.subarray(0, end), bounds }
    }

    /**
     * Uses tangents so sampled circles never leave copper slivers inside a pad.
     * @param {object} circle Analytic circle metadata.
     * @param {number} pointCount Source contour resolution.
     * @returns {object} Conservative circular prism.
     */
    static #circle(circle, pointCount) {
        const count = Math.max(32, pointCount)
        const { centerX, centerY, radius } = circle
        const halfEdge = radius * Math.tan(Math.PI / count)
        const planes = new Float64Array(count * this.PLANE_LENGTH)
        for (let i = 0; i < count; i += 1) {
            const angle = (2 * Math.PI * i) / count
            const x = Math.cos(angle),
                y = Math.sin(angle)
            const middle = y * centerX - x * centerY
            const plane = i * this.PLANE_LENGTH
            planes[plane] = -x
            planes[plane + 1] = -y
            planes[plane + 2] = -x * centerX - y * centerY - radius
            planes[plane + 3] = middle - halfEdge
            planes[plane + 4] = middle + halfEdge
        }
        const extent = radius / Math.cos(Math.PI / count)
        return {
            planes,
            bounds: {
                minX: centerX - extent,
                maxX: centerX + extent,
                minY: centerY - extent,
                maxY: centerY + extent
            }
        }
    }
}
