const VALUE_FIELDS = Object.freeze([
    // Authored labels come first: they read as written in the source design,
    // while the electrical fields may hold bare SI numbers.
    'display_value',
    'display_resistance',
    'display_capacitance',
    'display_inductance',
    'display_max_resistance',
    'value',
    'resistance',
    'capacitance',
    'inductance',
    'frequency',
    'voltage'
])

/**
 * Resolves the value of one CircuitJSON component for selection metadata.
 */
export class PcbScene3dCircuitJsonComponentValue {
    /**
     * Returns the first value field that holds visible text. Producers write
     * an empty string for an unknown value, so it counts as missing.
     * @param {object | null | undefined} sourceComponent Source component element.
     * @returns {string} Component value or an empty string.
     */
    static resolve(sourceComponent) {
        for (const field of VALUE_FIELDS) {
            const text = String(sourceComponent?.[field] ?? '').trim()
            if (text) {
                return text
            }
        }

        return ''
    }
}
