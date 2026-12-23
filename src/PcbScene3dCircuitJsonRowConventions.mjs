const UPSTREAM = Object.freeze({ yAxis: 'up', componentRotation: 'ccw' })

const TOOLKIT_CONVENTIONS = new Map([
    [
        'kicad',
        Object.freeze({
            yAxis: 'down',
            componentRotation: 'ccw',
            bottomPartsMirrorAngles: true,
            bottomTextsMirrorAngles: true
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
     * So do their texts on the bottom, whether they are mirrored or not.
     * @param {{ elementsByType: Map<string, object[]> }} index CircuitJSON index.
     * @param {string | undefined} sourceFormat Format of the source document, if known.
     * @returns {{ yAxis: 'up' | 'down', componentRotation: 'ccw' | 'cw', bottomPartsMirrorAngles?: boolean, bottomTextsMirrorAngles?: boolean }}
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
     * only rows that count `y` up have to state it. In all others the text
     * factory turns a text as it reads, so the other way when it is mirrored.
     * Rows whose angles follow the side instead state the opposite angle for
     * texts that are mirrored on the top or readable from the top on the bottom.
     * @param {{ yAxis?: 'up' | 'down', bottomTextsMirrorAngles?: boolean } | null | undefined} conventions Row conventions.
     * @param {{ mirrored?: boolean, rotation?: number } | null} [text] Text primitive with the angle of its row.
     * @param {'top' | 'bottom' | null} [side] Side of the layer of the text.
     * @returns {{ yAxis?: 'up', rotation?: number }}
     */
    static textFields(conventions, text = null, side = null) {
        if (conventions?.yAxis === 'up') return { yAxis: 'up' }

        const rotation = Number(text?.rotation) || 0
        const readsWithSide = Boolean(text?.mirrored) === (side === 'bottom')
        return conventions?.bottomTextsMirrorAngles === true &&
            rotation !== 0 &&
            !readsWithSide
            ? { rotation: -rotation }
            : {}
    }

    /**
     * Resolves where a text lies beside its anchor. The names of the nine
     * places state the height first, so `top_center` is a text below its anchor
     * that is centered sideways only.
     * @param {object | null | undefined} text CircuitJSON text element.
     * @returns {{ hAlign: 'left' | 'center' | 'right', vAlign: 'top' | 'center' | 'bottom' }}
     */
    static textAlignment(text) {
        const value = String(
            text?.source_anchor_alignment || text?.anchor_alignment || ''
        ).toLowerCase()
        const isCentered =
            !value.includes('top') && /center|middle/u.test(value)
        return {
            hAlign: value.includes('left')
                ? 'left'
                : value.includes('right')
                  ? 'right'
                  : 'center',
            vAlign: value.includes('bottom')
                ? 'bottom'
                : isCentered
                  ? 'center'
                  : 'top'
        }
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
