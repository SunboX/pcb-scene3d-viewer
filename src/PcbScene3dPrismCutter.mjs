import { PcbScene3dAabbIndex } from './PcbScene3dAabbIndex.mjs'
import { PcbScene3dCopperOcclusionPlanes } from './PcbScene3dCopperOcclusionPlanes.mjs'
import { PcbScene3dTriangleBuffer } from './PcbScene3dTriangleBuffer.mjs'

/**
 * Cuts upright prisms, for example drills, out of triangles. The remaining
 * triangles end exactly where a prism begins. A triangle is only split along
 * those planes of a prism whose edges it meets, so it falls into few pieces.
 *
 * Neighboring triangles of a list mostly lie close to each other. So the
 * prisms are looked up for whole blocks, and blocks without any prism nearby
 * are copied as they are.
 */
export class PcbScene3dPrismCutter {
    static #BLOCK_LENGTH = 9 * 24
    static #MIN_DOUBLE_AREA_SQUARED = 1e-20
    /** What lies closer to a plane is split exactly, since rounding decides. */
    static #CLEAR_DISTANCE = 1e-9
    /** Keeps edges that a triangle meets in one of their ends only. */
    static #EDGE_TOLERANCE = 1e-6
    /** Keeps sharp corners from reaching far, as a multiple of the overlap. */
    static #MAX_CORNER_REACH = 4
    /** Numbers per plane: normal, offset, and both ends of its edge. */
    static #PLANE_LENGTH = 5

    /** @type {{ x: number, y: number }[][]} */
    #cutouts
    /** @type {number} */
    #overlap
    /** @type {PcbScene3dAabbIndex | null} */
    #index = null

    /** Distances of the corners of a polygon to a plane, used again and again. */
    #distances = new Float64Array(64)

    /**
     * Creates a cutter that prepares its cutouts once, on the first cut. The
     * cutouts must not change afterwards.
     *
     * The corners of one piece often lie somewhere on the edge of the next one.
     * Graphics hardware rounds both, which leaves gaps that show as single
     * pixels in large bright areas. Pieces that overlap a little hide them, but
     * they also reach into the prisms by this distance.
     * @param {{ x: number, y: number }[][]} [cutouts] Outlines of the prisms.
     * @param {{ overlap?: number }} [options] Distance in mil that pieces reach over their borders.
     */
    constructor(cutouts = [], { overlap = 0 } = {}) {
        this.#cutouts = Array.isArray(cutouts) ? cutouts : []
        this.#overlap = overlap
    }

    /**
     * Cuts all prisms out of a list of triangles and returns the list itself
     * when no prism touches any of them.
     * @template {ArrayLike<number>} T
     * @param {T} positions Coordinates, nine per triangle.
     * @returns {T | Float32Array} Remaining triangles.
     */
    remaining(positions) {
        return this.cut(positions) ?? positions
    }

    /**
     * Cuts all prisms out of a list of triangles.
     * @param {ArrayLike<number>} positions Coordinates, nine per triangle.
     * @returns {Float32Array | null} Remaining triangles, or null when no prism touches any of them.
     */
    cut(positions) {
        const end = positions.length - (positions.length % 9)
        if (!end || !this.#cutouts.length) return null

        this.#index ??= PcbScene3dPrismCutter.#buildIndex(this.#cutouts)
        const remaining = new PcbScene3dTriangleBuffer(end)
        let copiedUntil = 0
        let isCut = false

        for (
            let start = 0;
            start < end;
            start += PcbScene3dPrismCutter.#BLOCK_LENGTH
        ) {
            const blockEnd = Math.min(
                start + PcbScene3dPrismCutter.#BLOCK_LENGTH,
                end
            )
            const prisms = this.#index.query(
                PcbScene3dPrismCutter.#bounds(positions, start, blockEnd)
            )
            if (!prisms.length) continue

            for (let offset = start; offset < blockEnd; offset += 9) {
                const pieces = this.#cutTriangle(positions, offset, prisms)
                if (!pieces) continue

                remaining.append(positions, copiedUntil, offset)
                for (const piece of pieces) {
                    remaining.appendFan(
                        this.#overlap ? this.#widen(piece) : piece
                    )
                }
                copiedUntil = offset + 9
                isCut = true
            }
        }
        if (!isCut) return null

        remaining.append(positions, copiedUntil, end)
        return remaining.values
    }

    /**
     * Indexes the prisms of cutouts by their bounds.
     * @param {{ x: number, y: number }[][]} cutouts Outlines of the prisms.
     * @returns {PcbScene3dAabbIndex}
     */
    static #buildIndex(cutouts) {
        return new PcbScene3dAabbIndex(
            PcbScene3dCopperOcclusionPlanes.prepare(cutouts).map(
                ({ planes, bounds }) => ({
                    bounds,
                    planes: Float64Array.from(
                        planes.flatMap(({ x, y, offset, from, to }) => [
                            x,
                            y,
                            offset,
                            from,
                            to
                        ])
                    )
                })
            )
        )
    }

    /**
     * Cuts prisms out of one triangle.
     * @param {ArrayLike<number>} positions Coordinates.
     * @param {number} offset Start of the triangle.
     * @param {{ planes: Float64Array, bounds: object }[]} prisms Prisms nearby.
     * @returns {number[][] | null} Remaining convex polygons, or null when no prism touches the triangle.
     */
    #cutTriangle(positions, offset, prisms) {
        const ax = positions[offset]
        const ay = positions[offset + 1]
        const bx = positions[offset + 3]
        const by = positions[offset + 4]
        const cx = positions[offset + 6]
        const cy = positions[offset + 7]
        const minX = Math.min(ax, bx, cx)
        const minY = Math.min(ay, by, cy)
        const maxX = Math.max(ax, bx, cx)
        const maxY = Math.max(ay, by, cy)
        let polygons = null
        let isCut = false
        for (const prism of prisms) {
            const { bounds, planes } = prism
            if (
                minX > bounds.maxX ||
                maxX < bounds.minX ||
                minY > bounds.maxY ||
                maxY < bounds.minY
            ) {
                continue
            }
            if (!polygons) {
                if (
                    PcbScene3dPrismCutter.#isTriangleOutside(
                        ax,
                        ay,
                        bx,
                        by,
                        cx,
                        cy,
                        planes
                    )
                ) {
                    continue
                }
                polygons = [
                    [
                        ax,
                        ay,
                        positions[offset + 2],
                        bx,
                        by,
                        positions[offset + 5],
                        cx,
                        cy,
                        positions[offset + 8]
                    ]
                ]
            }

            const remaining = []
            for (const polygon of polygons) {
                if (this.#subtract(polygon, prism, remaining)) isCut = true
            }
            polygons = remaining
            if (!polygons.length) break
        }
        return isCut ? polygons : null
    }

    /**
     * Tells whether one of the planes has a whole triangle on its outer side.
     * A wall that lies in the plane belongs to the prism.
     * @param {number} ax First corner.
     * @param {number} ay First corner.
     * @param {number} bx Second corner.
     * @param {number} by Second corner.
     * @param {number} cx Third corner.
     * @param {number} cy Third corner.
     * @param {Float64Array} planes Planes that face inward.
     * @returns {boolean}
     */
    static #isTriangleOutside(ax, ay, bx, by, cx, cy, planes) {
        for (
            let plane = 0;
            plane < planes.length;
            plane += PcbScene3dPrismCutter.#PLANE_LENGTH
        ) {
            const x = planes[plane]
            const y = planes[plane + 1]
            const offset = planes[plane + 2]
            const a = x * ax + y * ay - offset
            const b = x * bx + y * by - offset
            const c = x * cx + y * cy - offset
            if (
                a <= 0 &&
                b <= 0 &&
                c <= 0 &&
                a + b + c < -PcbScene3dPrismCutter.#CLEAR_DISTANCE
            ) {
                return true
            }
        }
        return false
    }

    /**
     * Subtracts a prism from a convex polygon.
     * @param {number[]} polygon Coordinates, three per corner.
     * @param {{ planes: Float64Array, bounds: object }} prism Prism with planes that face inward.
     * @param {number[][]} remaining List that gets the convex polygons outside of the prism.
     * @returns {boolean} Whether the prism takes something away.
     */
    #subtract(polygon, prism, remaining) {
        const { planes } = prism
        const start = remaining.length
        const keep = () => {
            remaining.length = start
            remaining.push(polygon)
            return false
        }
        if (
            PcbScene3dPrismCutter.#areApart(
                PcbScene3dPrismCutter.#bounds(polygon, 0, polygon.length),
                prism.bounds
            ) ||
            PcbScene3dPrismCutter.#isOutside(polygon, planes)
        ) {
            return keep()
        }

        let inside = polygon
        let isPlaneLeftOut = false
        for (
            let plane = 0;
            plane < planes.length;
            plane += PcbScene3dPrismCutter.#PLANE_LENGTH
        ) {
            if (!this.#measure(inside, planes, plane)) continue
            if (!this.#meetsEdge(inside, planes, plane)) {
                isPlaneLeftOut = true
                continue
            }

            const outside = []
            inside = this.#split(inside, outside)
            // No intersection means all tentative pieces together are the input.
            if (inside.length < 9) return keep()
            if (PcbScene3dPrismCutter.#hasArea(outside)) remaining.push(outside)
        }
        // What is left lies in the prism as a whole or not at all.
        return (
            (PcbScene3dPrismCutter.#hasArea(inside) &&
                !(
                    isPlaneLeftOut &&
                    PcbScene3dPrismCutter.#isMiddleOutside(inside, planes)
                )) ||
            keep()
        )
    }

    /**
     * Tells whether one of the planes has the whole polygon on its outer side.
     * A wall that lies in the plane belongs to the prism.
     * @param {number[]} polygon Coordinates, three per corner.
     * @param {Float64Array} planes Planes that face inward.
     * @returns {boolean}
     */
    static #isOutside(polygon, planes) {
        for (
            let plane = 0;
            plane < planes.length;
            plane += PcbScene3dPrismCutter.#PLANE_LENGTH
        ) {
            const x = planes[plane]
            const y = planes[plane + 1]
            const offset = planes[plane + 2]
            let sum = 0
            let corner = 0
            while (corner < polygon.length) {
                const distance =
                    x * polygon[corner] + y * polygon[corner + 1] - offset
                if (distance > 0) break
                sum += distance
                corner += 3
            }
            if (
                corner >= polygon.length &&
                sum < -PcbScene3dPrismCutter.#CLEAR_DISTANCE
            ) {
                return true
            }
        }
        return false
    }

    /**
     * Tells whether the middle of a polygon lies outside of a prism.
     * @param {number[]} polygon Coordinates, three per corner.
     * @param {Float64Array} planes Planes that face inward.
     * @returns {boolean}
     */
    static #isMiddleOutside(polygon, planes) {
        const count = polygon.length / 3
        let middleX = 0
        let middleY = 0
        for (let corner = 0; corner < polygon.length; corner += 3) {
            middleX += polygon[corner] / count
            middleY += polygon[corner + 1] / count
        }
        for (
            let plane = 0;
            plane < planes.length;
            plane += PcbScene3dPrismCutter.#PLANE_LENGTH
        ) {
            if (
                planes[plane] * middleX +
                    planes[plane + 1] * middleY -
                    planes[plane + 2] <
                -PcbScene3dPrismCutter.#CLEAR_DISTANCE
            ) {
                return true
            }
        }
        return false
    }

    /**
     * Tells whether a polygon meets the edge of the prism that lies in the
     * plane its corners were measured to. Polygons that only meet the plane
     * beyond the ends of the edge need no split there.
     * @param {number[]} polygon Coordinates, three per corner.
     * @param {Float64Array} planes Planes that face inward.
     * @param {number} plane Start of the plane.
     * @returns {boolean}
     */
    #meetsEdge(polygon, planes, plane) {
        const x = planes[plane]
        const y = planes[plane + 1]
        let from = Infinity
        let to = -Infinity
        const last = polygon.length - 3
        let previousDistance = this.#distances[last / 3]
        let previousPlace = x * polygon[last + 1] - y * polygon[last]
        for (let corner = 0; corner < polygon.length; corner += 3) {
            const distance = this.#distances[corner / 3]
            const place = x * polygon[corner + 1] - y * polygon[corner]
            if (
                (distance > 0 && previousDistance < 0) ||
                (distance < 0 && previousDistance > 0)
            ) {
                const share = previousDistance / (previousDistance - distance)
                const crossing = previousPlace + share * (place - previousPlace)
                from = Math.min(from, crossing)
                to = Math.max(to, crossing)
            } else if (distance === 0) {
                from = Math.min(from, place)
                to = Math.max(to, place)
            }
            previousDistance = distance
            previousPlace = place
        }
        // A polygon that lies on the outer side only has to be split as well.
        return (
            from > to ||
            (from <=
                planes[plane + 4] + PcbScene3dPrismCutter.#EDGE_TOLERANCE &&
                to >= planes[plane + 3] - PcbScene3dPrismCutter.#EDGE_TOLERANCE)
        )
    }

    /**
     * Measures the distances of all corners to a plane.
     * @param {number[]} polygon Coordinates, three per corner.
     * @param {Float64Array} planes Planes that face inward.
     * @param {number} plane Start of the plane.
     * @returns {boolean} Whether any corner lies on the outer side.
     */
    #measure(polygon, planes, plane) {
        const count = polygon.length / 3
        if (count > this.#distances.length) {
            this.#distances = new Float64Array(count * 2)
        }
        const x = planes[plane]
        const y = planes[plane + 1]
        const offset = planes[plane + 2]
        let isAnyOutside = false
        for (let corner = 0; corner < count; corner += 1) {
            const distance =
                x * polygon[corner * 3] + y * polygon[corner * 3 + 1] - offset
            this.#distances[corner] = distance
            if (distance < 0) isAnyOutside = true
        }
        return isAnyOutside
    }

    /**
     * Splits a polygon at the plane that its corners were measured to.
     * @param {number[]} polygon Coordinates, three per corner.
     * @param {number[]} outside List that gets the part on the outer side.
     * @returns {number[]} Part on the inner side.
     */
    #split(polygon, outside) {
        const inside = []
        let previous = polygon.length - 3
        let previousDistance = this.#distances[previous / 3]
        for (let corner = 0; corner < polygon.length; corner += 3) {
            const x = polygon[corner]
            const y = polygon[corner + 1]
            const z = polygon[corner + 2]
            const distance = this.#distances[corner / 3]
            if (
                (distance > 0 && previousDistance < 0) ||
                (distance < 0 && previousDistance > 0)
            ) {
                const share = previousDistance / (previousDistance - distance)
                const px = polygon[previous]
                const py = polygon[previous + 1]
                const pz = polygon[previous + 2]
                const crossX = px + share * (x - px)
                const crossY = py + share * (y - py)
                const crossZ = pz + share * (z - pz)
                inside.push(crossX, crossY, crossZ)
                outside.push(crossX, crossY, crossZ)
            }
            if (distance >= 0) inside.push(x, y, z)
            if (distance <= 0) outside.push(x, y, z)
            previous = corner
            previousDistance = distance
        }
        return inside
    }

    /**
     * Moves the edges of a convex polygon outward within its plane.
     * @param {number[]} polygon Coordinates, three per corner.
     * @returns {number[]} Slightly larger polygon.
     */
    #widen(polygon) {
        const end = polygon.length
        let normalX = 0
        let normalY = 0
        let normalZ = 0
        for (let from = end - 3, to = 0; to < end; from = to, to += 3) {
            const x = polygon[from] - polygon[0]
            const y = polygon[from + 1] - polygon[1]
            const z = polygon[from + 2] - polygon[2]
            const nextX = polygon[to] - polygon[0]
            const nextY = polygon[to + 1] - polygon[1]
            const nextZ = polygon[to + 2] - polygon[2]
            normalX += y * nextZ - z * nextY
            normalY += z * nextX - x * nextZ
            normalZ += x * nextY - y * nextX
        }

        // Directions in which the edges move, by the corner they start from.
        const outward = new Array(end)
        for (let from = 0; from < end; from += 3) {
            const to = (from + 3) % end
            const x = polygon[to] - polygon[from]
            const y = polygon[to + 1] - polygon[from + 1]
            const z = polygon[to + 2] - polygon[from + 2]
            const outX = y * normalZ - z * normalY
            const outY = z * normalX - x * normalZ
            const outZ = x * normalY - y * normalX
            const length = Math.sqrt(outX * outX + outY * outY + outZ * outZ)
            const scale = length ? 1 / length : 0
            outward[from] = outX * scale
            outward[from + 1] = outY * scale
            outward[from + 2] = outZ * scale
        }

        const widened = new Array(end)
        for (let before = end - 3, corner = 0; corner < end; corner += 3) {
            const x = outward[before] + outward[corner]
            const y = outward[before + 1] + outward[corner + 1]
            const z = outward[before + 2] + outward[corner + 2]
            const lengthSquared = x * x + y * y + z * z
            // The full way of a corner is 2 / length, in this direction.
            const reach = lengthSquared
                ? this.#overlap *
                  Math.min(
                      2 / lengthSquared,
                      PcbScene3dPrismCutter.#MAX_CORNER_REACH /
                          Math.sqrt(lengthSquared)
                  )
                : 0
            widened[corner] = polygon[corner] + x * reach
            widened[corner + 1] = polygon[corner + 1] + y * reach
            widened[corner + 2] = polygon[corner + 2] + z * reach
            before = corner
        }
        return widened
    }

    /**
     * Tells whether a polygon is more than a line. Upright polygons count too.
     * @param {number[]} polygon Coordinates, three per corner.
     * @returns {boolean}
     */
    static #hasArea(polygon) {
        const [ax, ay, az] = polygon
        for (let corner = 3; corner + 3 < polygon.length; corner += 3) {
            const ux = polygon[corner] - ax
            const uy = polygon[corner + 1] - ay
            const uz = polygon[corner + 2] - az
            const vx = polygon[corner + 3] - ax
            const vy = polygon[corner + 4] - ay
            const vz = polygon[corner + 5] - az
            const x = uy * vz - uz * vy
            const y = uz * vx - ux * vz
            const z = ux * vy - uy * vx
            if (
                x * x + y * y + z * z >
                PcbScene3dPrismCutter.#MIN_DOUBLE_AREA_SQUARED
            ) {
                return true
            }
        }
        return false
    }

    /**
     * Returns the bounds of a part of a coordinate list.
     * @param {ArrayLike<number>} positions Coordinates, three per point.
     * @param {number} start First coordinate.
     * @param {number} end End of the part.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #bounds(positions, start, end) {
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        for (let index = start; index < end; index += 3) {
            const x = positions[index]
            const y = positions[index + 1]
            minX = Math.min(minX, x)
            minY = Math.min(minY, y)
            maxX = Math.max(maxX, x)
            maxY = Math.max(maxY, y)
        }
        return { minX, minY, maxX, maxY }
    }

    /**
     * Tells whether two bounds have no point in common.
     * @param {object} first First bounds.
     * @param {object} second Second bounds.
     * @returns {boolean}
     */
    static #areApart(first, second) {
        return (
            first.minX > second.maxX ||
            first.maxX < second.minX ||
            first.minY > second.maxY ||
            first.maxY < second.minY
        )
    }
}
