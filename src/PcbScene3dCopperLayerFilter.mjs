/**
 * Filters copper primitives to one outer board side.
 */
export class PcbScene3dCopperLayerFilter {
    static #TOP_COPPER_LAYER_ID = 1
    static #BOTTOM_COPPER_LAYER_ID = 32
    // Whole words, so that names like `Bottom Layer` count as well.
    static #TOP_NAME = /(^|[^a-z])(top|front|f\.cu)([^a-z]|$)/u
    static #BOTTOM_NAME = /(^|[^a-z])(bottom|back|b\.cu)([^a-z]|$)/u

    /**
     * Filters one track list to one outer copper face.
     * @param {any[] | undefined} tracks Track primitives.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {any[]}
     */
    static tracks(tracks, side) {
        return (tracks || []).filter((track) =>
            PcbScene3dCopperLayerFilter.#matchesCopperLayer(track, side)
        )
    }

    /**
     * Filters one arc list to one outer copper face.
     * @param {any[] | undefined} arcs Arc primitives.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {any[]}
     */
    static arcs(arcs, side) {
        return (arcs || []).filter((arc) =>
            PcbScene3dCopperLayerFilter.#matchesCopperLayer(arc, side)
        )
    }

    /**
     * Filters one filled copper list to one outer copper face.
     * @param {any[] | undefined} fills Filled copper primitives.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {any[]}
     */
    static fills(fills, side) {
        return (fills || []).filter((fill) =>
            PcbScene3dCopperLayerFilter.#matchesCopperLayer(fill, side)
        )
    }

    /**
     * Resolves the outer copper face of one primitive.
     * @param {{ layerId?: number, layerCode?: number, layer?: string, layerName?: string, side?: string, layerSide?: string, mountSide?: string }} primitive Primitive.
     * @returns {'top' | 'bottom' | null} Null on inner and other layers, and without a layer.
     */
    static side(primitive) {
        const layerId = PcbScene3dCopperLayerFilter.#layerId(primitive)
        if (Number.isFinite(layerId)) {
            if (layerId === PcbScene3dCopperLayerFilter.#BOTTOM_COPPER_LAYER_ID)
                return 'bottom'
            return layerId === PcbScene3dCopperLayerFilter.#TOP_COPPER_LAYER_ID
                ? 'top'
                : null
        }

        const name = PcbScene3dCopperLayerFilter.#layerName(primitive)
        if (PcbScene3dCopperLayerFilter.#BOTTOM_NAME.test(name)) return 'bottom'
        return PcbScene3dCopperLayerFilter.#TOP_NAME.test(name) ? 'top' : null
    }

    /**
     * Returns true when one primitive states its layer or side.
     * @param {object} primitive Primitive.
     * @returns {boolean}
     */
    static hasLayer(primitive) {
        return (
            Number.isFinite(PcbScene3dCopperLayerFilter.#layerId(primitive)) ||
            PcbScene3dCopperLayerFilter.#layerName(primitive) !== ''
        )
    }

    /**
     * Returns true when one primitive belongs to the requested outer copper
     * face.
     * @param {object} primitive Primitive.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {boolean}
     */
    static #matchesCopperLayer(primitive, side) {
        return PcbScene3dCopperLayerFilter.side(primitive) === side
    }

    /**
     * Resolves the numeric layer of one primitive.
     * @param {object} primitive Primitive.
     * @returns {number} NaN without a numeric layer.
     */
    static #layerId(primitive) {
        return Number(primitive?.layerId ?? primitive?.layerCode ?? NaN)
    }

    /**
     * Resolves the layer or side name of one primitive.
     * @param {object} primitive Primitive.
     * @returns {string}
     */
    static #layerName(primitive) {
        return String(
            primitive?.layer ||
                primitive?.layerName ||
                primitive?.side ||
                primitive?.layerSide ||
                primitive?.mountSide ||
                ''
        )
            .trim()
            .toLowerCase()
    }
}
