import { PcbScene3dStrokeSampler } from './PcbScene3dStrokeSampler.mjs'

/**
 * Tells three.js how finely to draw the arcs of pads and vias. They become as
 * smooth as the round ends of tracks. More pieces would not be visible, but a
 * board draws thousands of them in every frame.
 */
export class PcbScene3dCurveSegments {
    /** A shape divides each arc into this many pieces per segment. */
    static #PIECES_PER_SEGMENT = 2

    /**
     * Resolves the `curveSegments` of a shape.
     * @param {{ radius: number, sweep: number }[]} arcs Arcs of the shape. All of them get equally many pieces.
     * @param {number} most Largest number of segments.
     * @returns {number}
     */
    static resolve(arcs, most) {
        const pieces = arcs.map(({ radius, sweep }) =>
            PcbScene3dStrokeSampler.segmentCount(radius, sweep)
        )
        return Math.min(
            Math.ceil(
                Math.max(1, ...pieces) /
                    PcbScene3dCurveSegments.#PIECES_PER_SEGMENT
            ),
            most
        )
    }
}
