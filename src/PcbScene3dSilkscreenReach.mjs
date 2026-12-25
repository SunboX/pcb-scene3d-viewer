import { PcbScene3dAabbIndex } from './PcbScene3dAabbIndex.mjs'
import { PcbScene3dCopperTextFactory } from './PcbScene3dCopperTextFactory.mjs'
import { PcbScene3dOutlineBounds } from './PcbScene3dOutlineBounds.mjs'

/**
 * Tells whether silkscreen lies near a place on one board face. A board has
 * thousands of pads and drills, and most of them never touch any silkscreen.
 */
export class PcbScene3dSilkscreenReach {
    /** Hairlines and the edges of areas are drawn a little wider. */
    static #MARGIN_MIL = 1

    /** @type {PcbScene3dAabbIndex} */
    #index
    /** @type {object[]} Silkscreen found last. */
    #found = []

    /**
     * Measures the silkscreen of one board face.
     * @param {{ tracks?: object[], arcs?: object[], fills?: object[], texts?: object[] } | undefined} silkscreen Silkscreen of the face.
     */
    constructor(silkscreen) {
        const { tracks, arcs, fills, texts } = silkscreen || {}
        this.#index = new PcbScene3dAabbIndex(
            [
                ...(tracks || []).map((track) =>
                    PcbScene3dSilkscreenReach.#trackBounds(track)
                ),
                ...(arcs || []).map((arc) =>
                    PcbScene3dSilkscreenReach.#arcBounds(arc)
                ),
                ...(fills || []).map((fill) =>
                    PcbScene3dSilkscreenReach.#fillBounds(fill)
                ),
                ...PcbScene3dCopperTextFactory.strokeTexts(texts).map((text) =>
                    PcbScene3dSilkscreenReach.#textBounds(text)
                )
            ]
                .filter(({ minX, maxX }) => minX <= maxX)
                .map((bounds) => ({ bounds }))
        )
    }

    /**
     * Returns true when silkscreen may lie within a circle.
     * @param {number} x X coordinate of its center.
     * @param {number} y Y coordinate of its center.
     * @param {number} radius Radius.
     * @returns {boolean}
     */
    touchesCircle(x, y, radius) {
        return this.touches({
            minX: x - radius,
            maxX: x + radius,
            minY: y - radius,
            maxY: y + radius
        })
    }

    /**
     * Returns true when silkscreen may lie within some bounds.
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }} bounds Bounds.
     * @returns {boolean}
     */
    touches(bounds) {
        this.#found.length = 0
        this.#index.queryInto(bounds, this.#found, { limit: 1 })
        return this.#found.length > 0
    }

    /**
     * Measures one track.
     * @param {{ x1?: number, y1?: number, x2?: number, y2?: number, width?: number }} track Track.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static #trackBounds(track) {
        return PcbScene3dOutlineBounds.resolve(
            [
                [
                    { x: Number(track?.x1 || 0), y: Number(track?.y1 || 0) },
                    { x: Number(track?.x2 || 0), y: Number(track?.y2 || 0) }
                ]
            ],
            PcbScene3dSilkscreenReach.#strokeReach(track?.width)
        )
    }

    /**
     * Measures the whole circle of one arc.
     * @param {{ x?: number, y?: number, radius?: number, width?: number }} arc Arc.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static #arcBounds(arc) {
        const point = { x: Number(arc?.x || 0), y: Number(arc?.y || 0) }
        return PcbScene3dOutlineBounds.resolve(
            [[point]],
            // The center line cannot lie within half the width of an arc.
            Math.abs(Number(arc?.radius || 0)) +
                PcbScene3dSilkscreenReach.#strokeReach(arc?.width) * 2
        )
    }

    /**
     * Measures one area.
     * @param {{ points?: object[], x1?: number, y1?: number, x2?: number, y2?: number }} fill Area.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static #fillBounds(fill) {
        return PcbScene3dOutlineBounds.resolve(
            [
                Array.isArray(fill?.points)
                    ? fill.points
                    : [
                          { x: Number(fill?.x1), y: Number(fill?.y1) },
                          { x: Number(fill?.x2), y: Number(fill?.y2) }
                      ]
            ],
            PcbScene3dSilkscreenReach.#MARGIN_MIL
        )
    }

    /**
     * Measures the strokes of one text.
     * @param {object} text Text.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static #textBounds(text) {
        const { strokes, width } = PcbScene3dCopperTextFactory.strokeLines(text)
        return PcbScene3dOutlineBounds.resolve(
            strokes,
            PcbScene3dSilkscreenReach.#strokeReach(width)
        )
    }

    /**
     * Resolves how far a stroke reaches from its center line.
     * @param {unknown} width Width of the stroke.
     * @returns {number}
     */
    static #strokeReach(width) {
        return (
            Math.abs(Number(width || 0)) / 2 +
            PcbScene3dSilkscreenReach.#MARGIN_MIL
        )
    }
}
