const UPSTREAM = Object.freeze({ yAxis: 'up', componentRotation: 'ccw' })

const TOOLKIT_CONVENTIONS = new Map([
    [
        'kicad',
        Object.freeze({
            yAxis: 'down',
            componentRotation: 'ccw',
            bottomPartsMirrorAngles: true
        })
    ],
    ['altium', Object.freeze({ yAxis: 'down', componentRotation: 'cw' })]
])

const TOOLKIT_SOFTWARE = new Map([
    ['kicad', 'kicad'],
    ['altium designer', 'altium']
])

/**
 * Tells how the rows of a CircuitJSON model count. CircuitJSON counts `y` up.
 * The toolkits for KiCad and Altium Designer keep the axes and angles of their
 * source files instead, and name the source.
 */
export class PcbScene3dCircuitJsonRowConventions {
    /**
     * Resolves the direction of `y` and the sense of rotations, both as seen
     * from the top. Rows of KiCad boards state the angles of flat shapes in
     * parts on the bottom as that side is seen, so they count the other way.
     * @param {{ elementsByType: Map<string, object[]> }} index CircuitJSON index.
     * @param {string | undefined} sourceFormat Format of the source document, if known.
     * @returns {{ yAxis: 'up' | 'down', componentRotation: 'ccw' | 'cw', bottomPartsMirrorAngles?: boolean }}
     */
    static resolve(index, sourceFormat) {
        const metadata = index.elementsByType.get('source_project_metadata')
        const software = String(metadata?.[0]?.software_used_string || '')
            .trim()
            .toLowerCase()

        return (
            TOOLKIT_CONVENTIONS.get(
                String(sourceFormat || '')
                    .trim()
                    .toLowerCase()
            ) ||
            TOOLKIT_CONVENTIONS.get(TOOLKIT_SOFTWARE.get(software)) ||
            UPSTREAM
        )
    }

    /**
     * Builds the field that tells the text factory how a text row counts. The
     * glyphs of the stroke font are drawn for boards that count `y` down, so
     * only rows that count `y` up have to state it.
     * @param {{ yAxis?: 'up' | 'down' } | null | undefined} conventions Row conventions.
     * @returns {{ yAxis?: 'up' }}
     */
    static textFields(conventions) {
        return conventions?.yAxis === 'up' ? { yAxis: 'up' } : {}
    }

    /**
     * Tells whether a text is mirrored as seen from the top. A row that states
     * it is taken at its word. Without a statement a text can be read from its
     * own side, so on the bottom it is mirrored.
     * @param {object | null | undefined} text CircuitJSON text element.
     * @param {'top' | 'bottom' | null} side Board side that shows the text.
     * @returns {boolean}
     */
    static isTextMirrored(text, side) {
        const stated =
            text?.is_mirrored ??
            text?.is_mirrored_from_top_view ??
            text?.mirrored
        return typeof stated === 'boolean' ? stated : side === 'bottom'
    }

    /**
     * Tells whether a filled shape has a line around it. The middle of that
     * line follows the edge, so the shape reaches half a line further out.
     * Only a stated width counts. CircuitJSON gives every shape a width, so
     * one that is filled in its terms (`is_filled`) has to state the line too.
     * @param {object | null | undefined} shape Filled CircuitJSON element.
     * @returns {boolean}
     */
    static hasFillOutline(shape) {
        const hasStroke = shape?.has_stroke ?? shape?.is_filled !== true
        return (
            hasStroke === true &&
            Number(shape?.stroke_width ?? shape?.strokeWidth) > 0
        )
    }
}
