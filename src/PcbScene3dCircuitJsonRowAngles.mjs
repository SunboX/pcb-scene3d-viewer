import { PcbScene3dCircuitJsonLayer } from './PcbScene3dCircuitJsonLayer.mjs'

const ANGLE_FIELDS = [
    'ccw_rotation',
    'hole_ccw_rotation',
    'rect_ccw_rotation',
    'rotation'
]
// Parts and models are placed by the scene frame, and the text factory knows
// how the texts of every source turn.
const PLACED_TYPES = new Set(['pcb_component', 'cad_component'])

/**
 * Brings the angles of flat board rows into the axes of their rows. The scene
 * detail turns shapes from `x` towards `y`. Rows that count `y` up and angles
 * counter-clockwise do the same, and so do rows that count `y` down and angles
 * clockwise. All others turn the opposite way.
 */
export class PcbScene3dCircuitJsonRowAngles {
    /**
     * Returns an index whose flat rows turn from `x` towards `y`.
     * @param {{ elementsByType: Map<string, object[]> }} index CircuitJSON index.
     * @param {{ yAxis: 'up' | 'down', componentRotation: 'ccw' | 'cw', bottomPartsMirrorAngles?: boolean }} conventions Row conventions.
     * @returns {{ elementsByType: Map<string, object[]> }}
     */
    static apply(index, conventions) {
        const turnsWithAxes =
            (conventions.yAxis === 'up') ===
            (conventions.componentRotation === 'ccw')
        const mirrorsBottom = conventions.bottomPartsMirrorAngles === true
        if (turnsWithAxes && !mirrorsBottom) return index

        const sides = PcbScene3dCircuitJsonRowAngles.#componentSides(index)
        const elementsByType = new Map(index.elementsByType)
        for (const [type, rows] of index.elementsByType) {
            if (!PcbScene3dCircuitJsonRowAngles.#isFlatRowType(type)) continue
            elementsByType.set(
                type,
                rows.map((row) => {
                    const isMirrored =
                        mirrorsBottom &&
                        PcbScene3dCircuitJsonRowAngles.#side(row, sides) ===
                            'bottom'
                    return turnsWithAxes !== isMirrored
                        ? row
                        : PcbScene3dCircuitJsonRowAngles.#reversed(row)
                })
            )
        }

        return { ...index, elementsByType }
    }

    /**
     * Collects the board side of every part.
     * @param {{ elementsByType: Map<string, object[]> }} index CircuitJSON index.
     * @returns {Map<string, 'top' | 'bottom'>}
     */
    static #componentSides(index) {
        return new Map(
            (index.elementsByType.get('pcb_component') || []).map(
                (component) => [
                    String(component?.pcb_component_id || ''),
                    PcbScene3dCircuitJsonLayer.side(component?.layer)
                ]
            )
        )
    }

    /**
     * Resolves the side whose sense the angle of a row follows: the side of its
     * part, or its own one without a part.
     * @param {object} row Flat board row.
     * @param {Map<string, 'top' | 'bottom'>} sides Side of every part.
     * @returns {'top' | 'bottom'}
     */
    static #side(row, sides) {
        return (
            sides.get(String(row?.pcb_component_id || '')) ||
            PcbScene3dCircuitJsonLayer.side(row?.layer)
        )
    }

    /**
     * Returns true for rows that are drawn flat on the board and state angles.
     * @param {string} type Element type.
     * @returns {boolean}
     */
    static #isFlatRowType(type) {
        return (
            type.startsWith('pcb_') &&
            !type.endsWith('_text') &&
            !PLACED_TYPES.has(type)
        )
    }

    /**
     * Returns a row that turns the other way, or the row itself without a turn.
     * @param {object} row Flat board row.
     * @returns {object}
     */
    static #reversed(row) {
        const turned = ANGLE_FIELDS.filter((field) => Number(row?.[field]))
        return turned.length
            ? {
                  ...row,
                  ...Object.fromEntries(
                      turned.map((field) => [field, -Number(row[field])])
                  )
              }
            : row
    }
}
