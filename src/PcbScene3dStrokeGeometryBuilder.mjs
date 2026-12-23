import { PcbScene3dStrokeBuilder } from './PcbScene3dStrokeBuilder.mjs'

/**
 * Appends triangle geometry for PCB stroke-style tracks and arcs. Use
 * `PcbScene3dStrokeBuilder` for many strokes, since it leaves out round ends
 * that lie inside of other strokes.
 */
export class PcbScene3dStrokeGeometryBuilder {
    /**
     * Appends one widened track with round end caps.
     * @param {number[]} positions Position buffer.
     * @param {{ x: number, y: number }} start Start point.
     * @param {{ x: number, y: number }} end End point.
     * @param {number} width Stroke width.
     * @param {number} z Z position.
     * @param {{ minWidth?: number }} [options] Stroke options.
     * @returns {void}
     */
    static appendTrack(positions, start, end, width, z, options = {}) {
        const strokes = new PcbScene3dStrokeBuilder({
            topZ: z,
            minWidth: options.minWidth
        })
        strokes.addTrack(start, end, width)
        PcbScene3dStrokeGeometryBuilder.#append(positions, strokes)
    }

    /**
     * Appends one widened arc band with round caps for open arcs.
     * @param {number[]} positions Position buffer.
     * @param {{ x: number, y: number }} center Arc center.
     * @param {{ radius?: number, width?: number, startAngle?: number, endAngle?: number, sweepAngle?: number }} arc
     * Arc primitive.
     * @param {number} z Z position.
     * @param {boolean} mirrorY Whether the arc is mirrored around the X axis.
     * @param {{ minWidth?: number, fullCircleEpsilon?: number }} [options]
     * Stroke options.
     * @returns {void}
     */
    static appendArc(positions, center, arc, z, mirrorY, options = {}) {
        const strokes = new PcbScene3dStrokeBuilder({
            topZ: z,
            minWidth: options.minWidth
        })
        strokes.addArc(center, arc, mirrorY, options.fullCircleEpsilon)
        PcbScene3dStrokeGeometryBuilder.#append(positions, strokes)
    }

    /**
     * Appends the triangles of strokes.
     * @param {number[]} positions Position buffer.
     * @param {PcbScene3dStrokeBuilder} strokes Strokes.
     * @returns {void}
     */
    static #append(positions, strokes) {
        for (const value of strokes.build()) positions.push(value)
    }
}
