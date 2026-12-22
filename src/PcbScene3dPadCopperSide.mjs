import { PcbScene3dCopperLayerFilter } from './PcbScene3dCopperLayerFilter.mjs'

const MULTI_LAYER_ID = 74

/**
 * Resolves on which outer faces of the board a pad has copper.
 */
export class PcbScene3dPadCopperSide {
    /**
     * Returns true when a pad has copper on one board face. The layer of a pad
     * without a hole decides first, since some sources state the same size for
     * every layer. The sizes of the faces decide otherwise.
     * @param {object} pad Normalized pad.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {boolean}
     */
    static reaches(pad, side) {
        if (!PcbScene3dPadCopperSide.isOnLayerOf(pad, side)) return false
        if (PcbScene3dPadCopperSide.#hasSideSize(pad, side)) return true

        const otherSide = side === 'bottom' ? 'top' : 'bottom'
        return (
            !PcbScene3dPadCopperSide.#hasSideSize(pad, otherSide) &&
            (Number(pad?.sizeMidX || 0) > 0 ||
                Number(pad?.sizeMidY || 0) > 0 ||
                PcbScene3dPadCopperSide.#isDrilled(pad))
        )
    }

    /**
     * Returns true unless the layer of a pad rules out one board face. Drilled
     * pads and pads on the multi-layer reach both faces, and so do pads that
     * state no numeric layer.
     * @param {object} pad Normalized pad.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {boolean}
     */
    static isOnLayerOf(pad, side) {
        const layerId = Number(pad?.layerId ?? pad?.layerCode)
        return (
            !(layerId > 0) ||
            layerId === MULTI_LAYER_ID ||
            PcbScene3dPadCopperSide.#isDrilled(pad) ||
            PcbScene3dCopperLayerFilter.side({ layerId }) === side
        )
    }

    /**
     * Returns true for pads with a hole.
     * @param {object} pad Normalized pad.
     * @returns {boolean}
     */
    static #isDrilled(pad) {
        return Number(pad?.holeDiameter || 0) > 0
    }

    /**
     * Returns true when a pad states a copper size for one board face.
     * @param {object} pad Normalized pad.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {boolean}
     */
    static #hasSideSize(pad, side) {
        const prefix = side === 'bottom' ? 'sizeBottom' : 'sizeTop'
        return (
            Number(pad?.[prefix + 'X'] || 0) > 0 ||
            Number(pad?.[prefix + 'Y'] || 0) > 0
        )
    }
}
