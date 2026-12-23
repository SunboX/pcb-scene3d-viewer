/**
 * Samples the round parts of widened strokes: their ends and their arcs. The
 * straight pieces are as long as a fixed tolerance allows, so wide curves get
 * many of them and hairlines only a few.
 */
export class PcbScene3dStrokeSampler {
    /** Largest distance between a curve and its straight pieces. */
    static #TOLERANCE_MIL = 0.03
    static #MAX_STEP = Math.PI / 4
    /** Far more than any curve on a board needs. */
    static #MAX_SEGMENTS = 4096
    static #ROUNDING = 1e-9

    /** Opening of a round end that no other stroke covers. */
    static HALF_CIRCLE = Object.freeze({ from: -Math.PI / 2, to: Math.PI / 2 })

    /**
     * Counts the straight pieces of a curve.
     * @param {number} radius Radius of its outer side.
     * @param {number} sweep Angle that the curve covers.
     * @returns {number}
     */
    static segmentCount(radius, sweep) {
        const share = PcbScene3dStrokeSampler.#TOLERANCE_MIL / radius
        const step =
            share < 1
                ? Math.min(
                      2 * Math.acos(1 - share),
                      PcbScene3dStrokeSampler.#MAX_STEP
                  )
                : PcbScene3dStrokeSampler.#MAX_STEP
        const count = Math.ceil(
            Math.abs(sweep) / step - PcbScene3dStrokeSampler.#ROUNDING
        )
        return Math.max(
            1,
            Math.min(count, PcbScene3dStrokeSampler.#MAX_SEGMENTS)
        )
    }

    /**
     * Visits the outer edges of a round end.
     * @param {number} x X coordinate of the end point.
     * @param {number} y Y coordinate of the end point.
     * @param {number} radius Half of the stroke's width.
     * @param {number} outwardX X coordinate of the direction out of the stroke, one long.
     * @param {number} outwardY Y coordinate of the direction out of the stroke, one long.
     * @param {{ from: number, to: number }} opening Part of the end that is needed, as angles to the outward direction.
     * @param {(startX: number, startY: number, endX: number, endY: number) => void} visit Gets each edge.
     * @returns {void}
     */
    static cap(x, y, radius, outwardX, outwardY, opening, visit) {
        const sweep = opening.to - opening.from
        // An even count keeps the outermost point of a whole round end.
        const segments =
            opening === PcbScene3dStrokeSampler.HALF_CIRCLE
                ? 2 * PcbScene3dStrokeSampler.segmentCount(radius, sweep / 2)
                : PcbScene3dStrokeSampler.segmentCount(radius, sweep)
        let startX = 0
        let startY = 0
        for (let index = 0; index <= segments; index += 1) {
            const angle = opening.from + (sweep * index) / segments
            const along = Math.cos(angle) * radius
            const across = Math.sin(angle) * radius
            const endX = x + outwardX * along - outwardY * across
            const endY = y + outwardY * along + outwardX * across
            if (index) visit(startX, startY, endX, endY)
            startX = endX
            startY = endY
        }
    }
}
