import { PcbScene3dCopperOcclusionPlanes } from './PcbScene3dCopperOcclusionPlanes.mjs'
import { PcbScene3dPolygonList } from './PcbScene3dPolygonList.mjs'
import { PcbScene3dPrismIndex } from './PcbScene3dPrismIndex.mjs'
import { PcbScene3dTriangleBuffer } from './PcbScene3dTriangleBuffer.mjs'

/** Numbers per plane: normal, offset, and both ends of its edge. */
const PLANE_LENGTH = PcbScene3dCopperOcclusionPlanes.PLANE_LENGTH

/**
 * Cuts upright prisms, for example drills, out of triangles. The remaining
 * triangles end exactly where a prism begins. A triangle is only split along
 * those planes of a prism whose edges it meets, so it falls into few pieces.
 *
 * Neighboring triangles of a list mostly lie close to each other. So the
 * prisms are looked up for whole blocks, and blocks without any prism nearby
 * are copied as they are. Where a block reaches past many prisms, for example
 * with long tracks between rows of pads, every triangle gets its own search.
 */
export class PcbScene3dPrismCutter {
    static #BLOCK_LENGTH = 9 * 24
    /** Most cutouts near a block that each of its triangles is compared with. */
    static #FEW_CUTOUTS = 6
    static #MIN_DOUBLE_AREA_SQUARED = 1e-20
    /** What lies closer to a plane is split exactly, since rounding decides. */
    static #CLEAR_DISTANCE = 1e-9
    /** Keeps edges that a triangle meets in one of their ends only. */
    static #EDGE_TOLERANCE = 1e-6
    /** Leaves room for the rounding of 32-bit coordinates. */
    static #ROUNDING_MARGIN = 0.01
    /** Keeps sharp corners from reaching far, as a multiple of the overlap. */
    static #MAX_CORNER_REACH = 4

    /**
     * Buffers that all cutters use again and again, since only one of them
     * cuts at a time: the pieces of a triangle before and after the next prism,
     * the part of a piece that still lies in the prism before and after the
     * next plane, the distances of its corners to that plane, and the
     * directions and corners of a widened piece.
     */
    static #pieces = new PcbScene3dPolygonList()
    static #nextPieces = new PcbScene3dPolygonList()
    static #inside = new Float64Array(192)
    static #nextInside = new Float64Array(192)
    static #distances = new Float64Array(64)
    static #outward = new Float64Array(192)
    static #widened = new Float64Array(192)

    /** @type {{ x: number, y: number }[][]} */
    #cutouts
    /** @type {number} */
    #overlap
    /** @type {number} */
    #exactContourCount
    /** @type {PcbScene3dPrismIndex | null} */
    #prisms = null

    /**
     * Creates a cutter that prepares every cutout once, when a triangle comes
     * near it for the first time. The cutouts must not change afterwards.
     *
     * The corners of one piece often lie somewhere on the edge of the next one.
     * Graphics hardware rounds both, which leaves gaps that show as single
     * pixels in large bright areas. Pieces that overlap a little hide them, but
     * they also reach into the prisms by this distance.
     * @param {{ x: number, y: number }[][]} [cutouts] Outlines of the prisms.
     * @param {{ overlap?: number, exactContourCount?: number }} [options] Overlap in mil and the number of initial contours to keep exact before the drill cutouts.
     */
    constructor(cutouts = [], { overlap = 0, exactContourCount = 0 } = {}) {
        this.#cutouts = Array.isArray(cutouts) ? cutouts : []
        this.#overlap = overlap
        this.#exactContourCount = exactContourCount
    }

    /**
     * Tells whether nothing would remain of a circle, because it lies in one of
     * the prisms as a whole. Its triangles need not even be built then.
     * @param {number} x X coordinate of its center.
     * @param {number} y Y coordinate of its center.
     * @param {number} radius Radius.
     * @returns {boolean}
     */
    takesCircle(x, y, radius) {
        return this.#nearbyPrisms().holdsCircle(
            x,
            y,
            radius + PcbScene3dPrismCutter.#ROUNDING_MARGIN
        )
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
     * @param {PcbScene3dTriangleBuffer} [removed] Receives the intersection with the union of the prisms.
     * @param {(ax: number, ay: number, bx: number, by: number) => void} [onEdge] Receives cut edges of horizontal faces.
     * @returns {Float32Array | null} Remaining triangles, or null when no prism touches any of them.
     */
    cut(positions, removed, onEdge) {
        const end = positions.length - (positions.length % 9)
        if (!end || !this.#cutouts.length) return null

        const index = this.#nearbyPrisms()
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
            const prisms = index.near(
                PcbScene3dPrismCutter.#bounds(positions, start, blockEnd),
                PcbScene3dPrismCutter.#FEW_CUTOUTS
            )
            if (prisms && !prisms.length) continue

            for (let offset = start; offset < blockEnd; offset += 9) {
                const pieces = this.#cutTriangle(
                    positions,
                    offset,
                    prisms ||
                        index.near(
                            PcbScene3dPrismCutter.#bounds(
                                positions,
                                offset,
                                offset + 9
                            )
                        ),
                    removed,
                    onEdge
                )
                if (!pieces) continue

                remaining.append(positions, copiedUntil, offset)
                this.#appendPieces(pieces, remaining)
                copiedUntil = offset + 9
                isCut = true
            }
        }
        if (!isCut) return null

        remaining.append(positions, copiedUntil, end)
        return remaining.values
    }

    /**
     * Returns the prisms, which are measured on the first use.
     * @returns {PcbScene3dPrismIndex}
     */
    #nearbyPrisms() {
        this.#prisms ??= new PcbScene3dPrismIndex(this.#cutouts, {
            exactContourCount: this.#exactContourCount
        })
        return this.#prisms
    }

    /**
     * Appends the pieces of a triangle, with the overlap that they need.
     * @param {PcbScene3dPolygonList} pieces Convex polygons.
     * @param {PcbScene3dTriangleBuffer} triangles List that gets them.
     * @returns {void}
     */
    #appendPieces(pieces, triangles) {
        let start = 0
        for (let index = 0; index < pieces.count; index += 1) {
            const end = pieces.endOf(index)
            if (this.#overlap) {
                const widened = this.#widen(pieces.values, start, end)
                triangles.appendFan(widened, 0, end - start)
            } else {
                triangles.appendFan(pieces.values, start, end)
            }
            start = end
        }
    }

    /**
     * Cuts prisms out of one triangle.
     * @param {ArrayLike<number>} positions Coordinates.
     * @param {number} offset Start of the triangle.
     * @param {{ planes: Float64Array, bounds: object }[]} prisms Prisms nearby.
     * @param {PcbScene3dTriangleBuffer} [removed] Receives any cut pieces.
     * @param {Function} [onEdge] Receives cut edges of horizontal faces.
     * @returns {PcbScene3dPolygonList | null} Remaining convex polygons until the next cut, or null when no prism touches the triangle.
     */
    #cutTriangle(positions, offset, prisms, removed, onEdge) {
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
        let pieces = null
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
            if (!pieces) {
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
                pieces = PcbScene3dPrismCutter.#pieces
                pieces.truncate()
                pieces.add(positions, offset, offset + 9)
            }

            const remaining = PcbScene3dPrismCutter.#nextPieces
            remaining.truncate()
            let start = 0
            for (let index = 0; index < pieces.count; index += 1) {
                const end = pieces.endOf(index)
                if (
                    PcbScene3dPrismCutter.#subtract(
                        pieces.values,
                        start,
                        end,
                        prism,
                        remaining,
                        removed
                    )
                ) {
                    isCut = true
                }
                start = end
            }
            PcbScene3dPrismCutter.#nextPieces = pieces
            PcbScene3dPrismCutter.#pieces = remaining
            pieces = remaining
            if (!pieces.count) break
        }
        if (
            onEdge &&
            isCut &&
            pieces.count &&
            positions[offset + 2] === positions[offset + 5] &&
            positions[offset + 2] === positions[offset + 8]
        ) {
            PcbScene3dPrismCutter.#cutEdges(pieces, prisms, onEdge)
        }
        return isCut ? pieces : null
    }

    /**
     * Report edges of the final surviving pieces. This excludes internal
     * seams between overlapping prisms and lines beyond a prism's corners.
     * @param {PcbScene3dPolygonList} pieces Remainder of one horizontal triangle.
     * @param {{ planes: Float64Array, bounds: object }[]} prisms Nearby prisms.
     * @param {Function} onEdge Receives segments facing the cutout.
     */
    static #cutEdges(pieces, prisms, onEdge) {
        const points = pieces.values
        let start = 0
        for (let i = 0; i < pieces.count; ++i) {
            const end = pieces.endOf(i)
            for (let a = end - 3, b = start; b < end; a = b, b += 3) {
                this.#cutEdge(
                    points[a],
                    points[a + 1],
                    points[b],
                    points[b + 1],
                    prisms,
                    onEdge
                )
            }
            start = end
        }
    }

    /**
     * Intersect a surviving edge with the finite sides of the prisms.
     * A common edge of overlapping openings must form only one wall.
     * @param {number} ax First X.
     * @param {number} ay First Y.
     * @param {number} bx Second X.
     * @param {number} by Second Y.
     * @param {{ planes: Float64Array, bounds: object }[]} prisms Nearby prisms.
     * @param {Function} onEdge Receives the visible segments.
     */
    static #cutEdge(ax, ay, bx, by, prisms, onEdge) {
        const tolerance = this.#EDGE_TOLERANCE
        let spans
        let forward
        for (const { planes, bounds } of prisms) {
            if (
                Math.min(ax, bx) > bounds.maxX + tolerance ||
                Math.max(ax, bx) < bounds.minX - tolerance ||
                Math.min(ay, by) > bounds.maxY + tolerance ||
                Math.max(ay, by) < bounds.minY - tolerance
            )
                continue
            for (let p = 0; p < planes.length; p += PLANE_LENGTH) {
                const x = planes[p],
                    y = planes[p + 1],
                    c = planes[p + 2]
                if (
                    Math.abs(x * ax + y * ay - c) > tolerance ||
                    Math.abs(x * bx + y * by - c) > tolerance
                )
                    continue
                const u = x * ay - y * ax,
                    v = x * by - y * bx
                const start = Math.min(u, v),
                    end = Math.max(u, v)
                const low = Math.max(start, planes[p + 3]),
                    high = Math.min(end, planes[p + 4])
                if (high - low <= tolerance) continue
                forward = v > u
                if (low <= start + tolerance && high >= end - tolerance) {
                    if (forward) onEdge(ax, ay, bx, by)
                    else onEdge(bx, by, ax, ay)
                    return
                }
                spans ??= []
                spans.push([
                    (low - start) / (end - start),
                    (high - start) / (end - start)
                ])
            }
        }
        if (!spans) return
        if (!forward) {
            ;[ax, bx] = [bx, ax]
            ;[ay, by] = [by, ay]
        }
        spans.sort((a, b) => a[0] - b[0])
        let last = 0
        for (const [from, to] of spans) {
            if (to <= last) continue
            const t = Math.max(from, last)
            onEdge(
                ax + t * (bx - ax),
                ay + t * (by - ay),
                ax + to * (bx - ax),
                ay + to * (by - ay)
            )
            last = to
        }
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
        for (let plane = 0; plane < planes.length; plane += PLANE_LENGTH) {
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
     * @param {ArrayLike<number>} polygon Coordinates, three per corner.
     * @param {number} from First coordinate of the polygon.
     * @param {number} to End of the polygon.
     * @param {{ planes: Float64Array, bounds: object }} prism Prism with planes that face inward.
     * @param {PcbScene3dPolygonList} remaining List that gets the convex polygons outside of the prism.
     * @param {PcbScene3dTriangleBuffer} [removed] Receives the portion inside this prism.
     * @returns {boolean} Whether the prism takes something away.
     */
    static #subtract(polygon, from, to, prism, remaining, removed) {
        const { planes, bounds } = prism
        const count = remaining.count
        if (
            !PcbScene3dPrismCutter.#isApart(polygon, from, to, bounds) &&
            !PcbScene3dPrismCutter.#isOutside(polygon, from, to, planes)
        ) {
            let inside = polygon
            let start = from
            let end = to
            let isPlaneLeftOut = false
            for (
                let plane = 0;
                plane < planes.length && end - start >= 9;
                plane += PLANE_LENGTH
            ) {
                if (
                    !PcbScene3dPrismCutter.#measure(
                        inside,
                        start,
                        end,
                        planes,
                        plane
                    )
                ) {
                    continue
                }
                if (
                    !PcbScene3dPrismCutter.#meetsEdge(
                        inside,
                        start,
                        end,
                        planes,
                        plane
                    )
                ) {
                    isPlaneLeftOut = true
                    continue
                }

                end = PcbScene3dPrismCutter.#split(
                    inside,
                    start,
                    end,
                    remaining
                )
                inside = PcbScene3dPrismCutter.#inside
                start = 0
            }
            // What is left lies in the prism as a whole or not at all.
            if (
                PcbScene3dPrismCutter.#hasArea(inside, start, end) &&
                !(
                    isPlaneLeftOut &&
                    PcbScene3dPrismCutter.#isMiddleOutside(
                        inside,
                        start,
                        end,
                        planes
                    )
                )
            ) {
                // Only outside pieces reach the next prism, so even overlapping
                // apertures contribute their common surface exactly once.
                removed?.appendFan(inside, start, end)
                return true
            }
        }
        // No intersection means all tentative pieces together are the input.
        remaining.truncate(count)
        remaining.add(polygon, from, to)
        return false
    }

    /**
     * Tells whether one of the planes has the whole polygon on its outer side.
     * A wall that lies in the plane belongs to the prism.
     * @param {ArrayLike<number>} polygon Coordinates, three per corner.
     * @param {number} start First coordinate of the polygon.
     * @param {number} end End of the polygon.
     * @param {Float64Array} planes Planes that face inward.
     * @returns {boolean}
     */
    static #isOutside(polygon, start, end, planes) {
        for (let plane = 0; plane < planes.length; plane += PLANE_LENGTH) {
            const x = planes[plane]
            const y = planes[plane + 1]
            const offset = planes[plane + 2]
            let sum = 0
            let corner = start
            while (corner < end) {
                const distance =
                    x * polygon[corner] + y * polygon[corner + 1] - offset
                if (distance > 0) break
                sum += distance
                corner += 3
            }
            if (corner >= end && sum < -PcbScene3dPrismCutter.#CLEAR_DISTANCE) {
                return true
            }
        }
        return false
    }

    /**
     * Tells whether the middle of a polygon lies outside of a prism.
     * @param {ArrayLike<number>} polygon Coordinates, three per corner.
     * @param {number} start First coordinate of the polygon.
     * @param {number} end End of the polygon.
     * @param {Float64Array} planes Planes that face inward.
     * @returns {boolean}
     */
    static #isMiddleOutside(polygon, start, end, planes) {
        const count = (end - start) / 3
        let middleX = 0
        let middleY = 0
        for (let corner = start; corner < end; corner += 3) {
            middleX += polygon[corner] / count
            middleY += polygon[corner + 1] / count
        }
        for (let plane = 0; plane < planes.length; plane += PLANE_LENGTH) {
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
     * @param {ArrayLike<number>} polygon Coordinates, three per corner.
     * @param {number} start First coordinate of the polygon.
     * @param {number} end End of the polygon.
     * @param {Float64Array} planes Planes that face inward.
     * @param {number} plane Start of the plane.
     * @returns {boolean}
     */
    static #meetsEdge(polygon, start, end, planes, plane) {
        const distances = PcbScene3dPrismCutter.#distances
        const x = planes[plane]
        const y = planes[plane + 1]
        let from = Infinity
        let to = -Infinity
        const last = end - 3
        let previousDistance = distances[(last - start) / 3]
        let previousPlace = x * polygon[last + 1] - y * polygon[last]
        for (let corner = start, index = 0; corner < end; corner += 3) {
            const distance = distances[index]
            index += 1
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
     * @param {ArrayLike<number>} polygon Coordinates, three per corner.
     * @param {number} start First coordinate of the polygon.
     * @param {number} end End of the polygon.
     * @param {Float64Array} planes Planes that face inward.
     * @param {number} plane Start of the plane.
     * @returns {boolean} Whether any corner lies on the outer side.
     */
    static #measure(polygon, start, end, planes, plane) {
        const count = (end - start) / 3
        if (count > PcbScene3dPrismCutter.#distances.length) {
            PcbScene3dPrismCutter.#distances = new Float64Array(count * 2)
        }
        const distances = PcbScene3dPrismCutter.#distances
        const x = planes[plane]
        const y = planes[plane + 1]
        const offset = planes[plane + 2]
        let isAnyOutside = false
        for (let corner = start, index = 0; corner < end; corner += 3) {
            const distance =
                x * polygon[corner] + y * polygon[corner + 1] - offset
            distances[index] = distance
            index += 1
            if (distance < 0) isAnyOutside = true
        }
        return isAnyOutside
    }

    /**
     * Splits a polygon at the plane that its corners were measured to. The part
     * on the inner side replaces the one that lay in the prism before.
     * @param {ArrayLike<number>} polygon Coordinates, three per corner.
     * @param {number} start First coordinate of the polygon.
     * @param {number} end End of the polygon.
     * @param {PcbScene3dPolygonList} remaining List that gets the part on the outer side, unless that is only a line.
     * @returns {number} Number of coordinates on the inner side.
     */
    static #split(polygon, start, end, remaining) {
        // Every corner adds at most itself and one crossing to each side.
        const room = (end - start) * 2
        const inside =
            PcbScene3dPrismCutter.#nextInside.length < room
                ? new Float64Array(room)
                : PcbScene3dPrismCutter.#nextInside
        const distances = PcbScene3dPrismCutter.#distances
        const outsideStart = remaining.open(room)
        const outside = remaining.values
        let insideEnd = 0
        let outsideEnd = outsideStart
        let previous = end - 3
        let previousDistance = distances[(previous - start) / 3]
        for (let corner = start, index = 0; corner < end; corner += 3) {
            const x = polygon[corner]
            const y = polygon[corner + 1]
            const z = polygon[corner + 2]
            const distance = distances[index]
            index += 1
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
                inside[insideEnd] = crossX
                inside[insideEnd + 1] = crossY
                inside[insideEnd + 2] = crossZ
                insideEnd += 3
                outside[outsideEnd] = crossX
                outside[outsideEnd + 1] = crossY
                outside[outsideEnd + 2] = crossZ
                outsideEnd += 3
            }
            if (distance >= 0) {
                inside[insideEnd] = x
                inside[insideEnd + 1] = y
                inside[insideEnd + 2] = z
                insideEnd += 3
            }
            if (distance <= 0) {
                outside[outsideEnd] = x
                outside[outsideEnd + 1] = y
                outside[outsideEnd + 2] = z
                outsideEnd += 3
            }
            previous = corner
            previousDistance = distance
        }
        PcbScene3dPrismCutter.#nextInside = PcbScene3dPrismCutter.#inside
        PcbScene3dPrismCutter.#inside = inside
        if (PcbScene3dPrismCutter.#hasArea(outside, outsideStart, outsideEnd)) {
            remaining.close(outsideEnd)
        }
        return insideEnd
    }

    /**
     * Moves the edges of a convex polygon outward within its plane.
     * @param {ArrayLike<number>} polygon Coordinates, three per corner.
     * @param {number} start First coordinate of the polygon.
     * @param {number} end End of the polygon.
     * @returns {Float64Array} Slightly larger polygon until the next one, from the first coordinate on.
     */
    #widen(polygon, start, end) {
        const length = end - start
        if (PcbScene3dPrismCutter.#widened.length < length) {
            PcbScene3dPrismCutter.#outward = new Float64Array(length * 2)
            PcbScene3dPrismCutter.#widened = new Float64Array(length * 2)
        }
        const originX = polygon[start]
        const originY = polygon[start + 1]
        const originZ = polygon[start + 2]
        let normalX = 0
        let normalY = 0
        let normalZ = 0
        for (let from = end - 3, to = start; to < end; from = to, to += 3) {
            const x = polygon[from] - originX
            const y = polygon[from + 1] - originY
            const z = polygon[from + 2] - originZ
            const nextX = polygon[to] - originX
            const nextY = polygon[to + 1] - originY
            const nextZ = polygon[to + 2] - originZ
            normalX += y * nextZ - z * nextY
            normalY += z * nextX - x * nextZ
            normalZ += x * nextY - y * nextX
        }

        // Directions in which the edges move, by the corner they start from.
        const outward = PcbScene3dPrismCutter.#outward
        for (let edge = 0; edge < length; edge += 3) {
            const from = start + edge
            const to = start + ((edge + 3) % length)
            const x = polygon[to] - polygon[from]
            const y = polygon[to + 1] - polygon[from + 1]
            const z = polygon[to + 2] - polygon[from + 2]
            const outX = y * normalZ - z * normalY
            const outY = z * normalX - x * normalZ
            const outZ = x * normalY - y * normalX
            const size = Math.sqrt(outX * outX + outY * outY + outZ * outZ)
            const scale = size ? 1 / size : 0
            outward[edge] = outX * scale
            outward[edge + 1] = outY * scale
            outward[edge + 2] = outZ * scale
        }

        const widened = PcbScene3dPrismCutter.#widened
        for (let before = length - 3, corner = 0; corner < length; ) {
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
            widened[corner] = polygon[start + corner] + x * reach
            widened[corner + 1] = polygon[start + corner + 1] + y * reach
            widened[corner + 2] = polygon[start + corner + 2] + z * reach
            before = corner
            corner += 3
        }
        return widened
    }

    /**
     * Tells whether a polygon is more than a line. Upright polygons count too.
     * @param {ArrayLike<number>} polygon Coordinates, three per corner.
     * @param {number} start First coordinate of the polygon.
     * @param {number} end End of the polygon.
     * @returns {boolean}
     */
    static #hasArea(polygon, start, end) {
        const ax = polygon[start]
        const ay = polygon[start + 1]
        const az = polygon[start + 2]
        for (let corner = start + 3; corner + 3 < end; corner += 3) {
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
     * Tells whether a polygon has no point within some bounds.
     * @param {ArrayLike<number>} polygon Coordinates, three per corner.
     * @param {number} start First coordinate of the polygon.
     * @param {number} end End of the polygon.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds Bounds.
     * @returns {boolean}
     */
    static #isApart(polygon, start, end, bounds) {
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        for (let corner = start; corner < end; corner += 3) {
            const x = polygon[corner]
            const y = polygon[corner + 1]
            minX = Math.min(minX, x)
            minY = Math.min(minY, y)
            maxX = Math.max(maxX, x)
            maxY = Math.max(maxY, y)
        }
        return (
            minX > bounds.maxX ||
            maxX < bounds.minX ||
            minY > bounds.maxY ||
            maxY < bounds.minY
        )
    }
}
