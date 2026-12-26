import polygonClipping from 'polygon-clipping'
import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'

/**
 * Resolves the outline of widened arcs for exported boards. Like tracks, open
 * arcs end round, a half width beyond their end points.
 */
export class PcbAssemblyArcOutline {
    static #DEGREES_PER_SEGMENT = 6
    static #MIN_SEGMENTS = 8
    static #CAP_SEGMENTS = 12
    static #MIN_RADIUS_MIL = 0.001
    static #FULL_CIRCLE_TOLERANCE = 0.001

    /**
     * Resolves the areas of one arc.
     * @param {{ x?: number, y?: number, centerX?: number, centerY?: number, radius?: number, width?: number, startAngle?: number, sweepAngle?: number, endAngle?: number }} arc Arc primitive.
     * @returns {{ outer: number[][], holes: number[][][] }[]}
     */
    static resolve(arc) {
        const halfWidth =
            Math.max(
                Number(arc?.width || 1),
                PcbAssemblyArcOutline.#MIN_RADIUS_MIL
            ) / 2
        const spec = {
            x: Number(arc?.x || arc?.centerX || 0),
            y: Number(arc?.y || arc?.centerY || 0),
            halfWidth,
            radius: Math.max(Number(arc?.radius || 0), halfWidth),
            start: Number(arc?.startAngle || 0),
            sweep: PcbAssemblyMeshUtils.resolveSweep(arc)
        }
        const { outer, inner } = PcbAssemblyArcOutline.#edges(spec)
        if (
            Math.abs(spec.sweep) >=
            360 - PcbAssemblyArcOutline.#FULL_CIRCLE_TOLERANCE
        ) {
            return [{ outer: [...outer, ...inner], holes: [] }]
        }

        const endCap = PcbAssemblyArcOutline.#cap(spec, true)
        const startCap = PcbAssemblyArcOutline.#cap(spec, false)
        if (!PcbAssemblyArcOutline.#touchesItself(spec)) {
            return [
                {
                    outer: [...outer, ...endCap, ...inner, ...startCap],
                    holes: []
                }
            ]
        }

        return polygonClipping
            .union(
                [[...outer, ...inner]],
                [[outer.at(-1), ...endCap, inner[0]]],
                [[inner.at(-1), ...startCap, outer[0]]]
            )
            .map(([edge, ...holes]) => ({ outer: edge, holes }))
    }

    /**
     * Samples the outer edge from the start to the end of an arc, and the inner
     * edge back to the start.
     * @param {{ x: number, y: number, halfWidth: number, radius: number, start: number, sweep: number }} spec Arc.
     * @returns {{ outer: number[][], inner: number[][] }}
     */
    static #edges({ x, y, halfWidth, radius, start, sweep }) {
        const segments = Math.max(
            Math.ceil(
                Math.abs(sweep) / PcbAssemblyArcOutline.#DEGREES_PER_SEGMENT
            ),
            PcbAssemblyArcOutline.#MIN_SEGMENTS
        )
        const angles = Array.from(
            { length: segments + 1 },
            (_, index) => start + (sweep * index) / segments
        )
        const innerRadius = Math.max(
            radius - halfWidth,
            PcbAssemblyArcOutline.#MIN_RADIUS_MIL
        )

        return {
            outer: angles.map((angle) =>
                PcbAssemblyArcOutline.#point(x, y, radius + halfWidth, angle)
            ),
            inner: angles
                .map((angle) =>
                    PcbAssemblyArcOutline.#point(x, y, innerRadius, angle)
                )
                .reverse()
        }
    }

    /**
     * Samples one round end between the edges of an arc: from the outer to the
     * inner edge at its end, and back at its start.
     * @param {{ x: number, y: number, halfWidth: number, radius: number, start: number, sweep: number }} spec Arc.
     * @param {boolean} isEnd Whether the cap lies at the end of the arc.
     * @returns {number[][]}
     */
    static #cap({ x, y, halfWidth, radius, start, sweep }, isEnd) {
        const angle = isEnd ? start + sweep : start
        const from = isEnd ? angle : angle + 180
        const turn = sweep < 0 ? -180 : 180
        const segments = PcbAssemblyArcOutline.#CAP_SEGMENTS
        const center = PcbAssemblyArcOutline.#point(x, y, radius, angle)

        return Array.from({ length: segments - 1 }, (_, index) =>
            PcbAssemblyArcOutline.#point(
                ...center,
                halfWidth,
                from + (turn * (index + 1)) / segments
            )
        )
    }

    /**
     * Returns true when the round ends can reach each other or another part of
     * the arc, so that its outline would cross itself.
     * @param {{ halfWidth: number, radius: number, sweep: number }} spec Arc.
     * @returns {boolean}
     */
    static #touchesItself({ halfWidth, radius, sweep }) {
        const gap = 360 - Math.abs(sweep)
        return (
            radius <= halfWidth + PcbAssemblyArcOutline.#MIN_RADIUS_MIL ||
            (gap < 180 &&
                radius * Math.sin((gap / 360) * Math.PI) <=
                    halfWidth + PcbAssemblyArcOutline.#MIN_RADIUS_MIL)
        )
    }

    /**
     * Resolves one point on a circle.
     * @param {number} x Center X.
     * @param {number} y Center Y.
     * @param {number} radius Radius.
     * @param {number} angleDeg Angle in degrees.
     * @returns {number[]}
     */
    static #point(x, y, radius, angleDeg) {
        const angle = (angleDeg * Math.PI) / 180
        return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius]
    }
}
