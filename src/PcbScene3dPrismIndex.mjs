import { PcbScene3dAabbIndex } from './PcbScene3dAabbIndex.mjs'
import { PcbScene3dCopperOcclusionPlanes } from './PcbScene3dCopperOcclusionPlanes.mjs'

/**
 * Finds the upright prisms of cutouts near a place. A board can have many
 * thousand cutouts that nothing ever comes near, so a cutout is only measured
 * at first. It falls into its prisms when somebody asks for that place.
 */
export class PcbScene3dPrismIndex {
    /** Fewest points of a cutout that can become a circle. */
    static #MIN_CIRCLE_POINTS = 8
    /** Smallest square of nearest by farthest point for a circle. */
    static #MIN_CIRCLE_SHARE = 0.9
    /** Tiny cutouts become circles whatever their shape, by this square. */
    static #MAX_TINY_SQUARE = 0.01
    /** Prisms of circles reach a little beyond the points. */
    static #CIRCLE_REACH = 1.005
    /** Prisms of a notched cutout that are searched one by one. */
    static #FEW_PRISMS = 8

    /** @type {PcbScene3dAabbIndex} */
    #index
    /** @type {number} */
    #exactContourCount
    /** @type {object[]} Cutouts found last. */
    #cutouts = []
    /** @type {{ planes: Float64Array, bounds: object }[]} Prisms found last. */
    #prisms = []

    /**
     * Measures cutouts. They must not change afterwards.
     * @param {{ x: number, y: number }[][]} cutouts Outlines of the prisms.
     * @param {{ exactContourCount?: number }} [options] Number of exact contours before the drill cutouts.
     */
    constructor(cutouts, { exactContourCount = 0 } = {}) {
        this.#exactContourCount = exactContourCount
        const measured = []
        for (const points of cutouts) {
            const bounds = PcbScene3dPrismIndex.#measure(points)
            if (!bounds) continue

            const order = measured.length
            measured.push({ points, bounds, order, prisms: null, index: null })
        }
        this.#index = new PcbScene3dAabbIndex(measured)
    }

    /**
     * Finds the prisms of all cutouts near some bounds, in the order of the
     * cutouts. The next search uses the same list again.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds Bounds.
     * @param {number} [limit] Largest number of cutouts that is still of use.
     * @returns {{ planes: Float64Array, bounds: object }[] | null} Null when more cutouts lie there, or one with many prisms.
     */
    near(bounds, limit = Infinity) {
        const cutouts = this.#cutouts
        const prisms = this.#prisms
        cutouts.length = 0
        prisms.length = 0
        this.#index.queryInto(bounds, cutouts, { limit: limit + 1 })
        if (cutouts.length > limit) return null

        if (cutouts.length > 1) {
            cutouts.sort((first, second) => first.order - second.order)
        }
        for (const cutout of cutouts) {
            cutout.prisms ??= PcbScene3dCopperOcclusionPlanes.prepare(
                [cutout.points],
                { preserveContours: cutout.order < this.#exactContourCount }
            )
            if (cutout.prisms.length <= PcbScene3dPrismIndex.#FEW_PRISMS) {
                for (const prism of cutout.prisms) prisms.push(prism)
                continue
            }
            if (limit < Infinity) return null

            cutout.index ??= new PcbScene3dAabbIndex(cutout.prisms)
            cutout.index.queryInto(bounds, prisms, { stable: true })
        }
        return prisms
    }

    /**
     * Tells whether a circle lies in one of the prisms as a whole.
     * @param {number} x X coordinate of its center.
     * @param {number} y Y coordinate of its center.
     * @param {number} radius Radius.
     * @returns {boolean}
     */
    holdsCircle(x, y, radius) {
        const prisms = this.near({
            minX: x - radius,
            minY: y - radius,
            maxX: x + radius,
            maxY: y + radius
        })
        const { PLANE_LENGTH } = PcbScene3dCopperOcclusionPlanes
        for (const { planes } of prisms) {
            let plane = 0
            while (
                plane < planes.length &&
                planes[plane] * x + planes[plane + 1] * y - planes[plane + 2] >=
                    radius
            ) {
                plane += PLANE_LENGTH
            }
            if (plane >= planes.length) return true
        }
        return false
    }

    /**
     * Resolves bounds that hold all prisms of a cutout. A cutout that is almost
     * round becomes a prism around its circle, whose corners lie outside of it.
     * @param {{ x: number, y: number }[]} points Outline.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number } | null} Null without any point.
     */
    static #measure(points) {
        if (!Array.isArray(points)) return null

        const bounds = {
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity
        }
        let count = 0
        let sumX = 0
        let sumY = 0
        let firstX = 0
        let firstY = 0
        let lastX = 0
        let lastY = 0
        for (const point of points) {
            const x = Number(point?.x || 0)
            const y = Number(point?.y || 0)
            if (!Number.isFinite(x) || !Number.isFinite(y)) continue
            if (count && x === lastX && y === lastY) continue

            if (!count) {
                firstX = x
                firstY = y
            }
            bounds.minX = Math.min(bounds.minX, x)
            bounds.minY = Math.min(bounds.minY, y)
            bounds.maxX = Math.max(bounds.maxX, x)
            bounds.maxY = Math.max(bounds.maxY, y)
            sumX += x
            sumY += y
            lastX = x
            lastY = y
            count += 1
        }
        if (count > 1 && firstX === lastX && firstY === lastY) {
            sumX -= lastX
            sumY -= lastY
            count -= 1
        }
        if (!count) return null
        if (count < PcbScene3dPrismIndex.#MIN_CIRCLE_POINTS) return bounds

        return PcbScene3dPrismIndex.#withCircle(
            bounds,
            points,
            sumX / count,
            sumY / count
        )
    }

    /**
     * Widens bounds for the circle that an outline may become.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds Bounds of the outline.
     * @param {{ x: number, y: number }[]} points Outline.
     * @param {number} x Middle of its points.
     * @param {number} y Middle of its points.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #withCircle(bounds, points, x, y) {
        let nearest = Infinity
        let farthest = 0
        for (const point of points) {
            const dx = Number(point?.x || 0) - x
            const dy = Number(point?.y || 0) - y
            const square = dx * dx + dy * dy
            if (!Number.isFinite(square)) continue

            nearest = Math.min(nearest, square)
            farthest = Math.max(farthest, square)
        }
        if (
            nearest < farthest * PcbScene3dPrismIndex.#MIN_CIRCLE_SHARE &&
            farthest > PcbScene3dPrismIndex.#MAX_TINY_SQUARE
        ) {
            return bounds
        }

        const reach = Math.sqrt(farthest) * PcbScene3dPrismIndex.#CIRCLE_REACH
        return {
            minX: Math.min(bounds.minX, x - reach),
            minY: Math.min(bounds.minY, y - reach),
            maxX: Math.max(bounds.maxX, x + reach),
            maxY: Math.max(bounds.maxY, y + reach)
        }
    }
}
