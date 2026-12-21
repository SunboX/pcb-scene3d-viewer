/**
 * Resolves the footprint name of one CircuitJSON component for selection
 * metadata.
 */
export class PcbScene3dCircuitJsonComponentFootprint {
    /**
     * Returns the footprint placed on the board, or the one the source names.
     * The part type (`ftype`) is no footprint and never stands in for one.
     * @param {object | null | undefined} component PCB component element.
     * @param {object | null | undefined} sourceComponent Source component element.
     * @returns {string} Footprint name or an empty string.
     */
    static resolve(component, sourceComponent) {
        const candidates = [
            component?.metadata?.kicad_footprint?.footprintName,
            sourceComponent?.footprint,
            sourceComponent?.footprint_name
        ]

        for (const candidate of candidates) {
            // CircuitJSON also allows structured footprints, which have no name.
            const text = typeof candidate === 'string' ? candidate.trim() : ''
            if (text) {
                return text
            }
        }

        return ''
    }
}
