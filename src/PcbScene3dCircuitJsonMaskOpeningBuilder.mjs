import { CircuitJsonUnits } from 'circuitjson-toolkit'
import { PcbScene3dCircuitJsonCopperTextBuilder } from './PcbScene3dCircuitJsonCopperTextBuilder.mjs'
import { PcbScene3dCircuitJsonSourceLayer } from './PcbScene3dCircuitJsonSourceLayer.mjs'
import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'

/** Rows that can hold a shape of a solder mask layer. */
const SHAPE_TYPES = [
    'pcb_note_path',
    'pcb_fabrication_note_path',
    'pcb_note_rect',
    'pcb_fabrication_note_rect',
    'pcb_note_line'
]

const CORNER_STEPS = 12

/**
 * Reads what a board or a footprint draws and writes into its solder mask.
 *
 * @typedef {import('./PcbScene3dDrawnMaskOpenings.mjs').MaskOpening} MaskOpening
 */
export class PcbScene3dCircuitJsonMaskOpeningBuilder {
    /**
     * Builds the fields of a scene detail.
     * @param {{ elementsByType: Map<string, object[]> }} index CircuitJSON index.
     * @param {{ yAxis?: 'up' | 'down', bottomTextsMirrorAngles?: boolean }} [conventions] How the text rows count.
     * @returns {{ maskOpenings?: MaskOpening[], maskTexts?: object[] }} Nothing for boards without such a drawing.
     */
    static detail(index, conventions) {
        const maskOpenings = SHAPE_TYPES.flatMap(
            (type) => index.elementsByType.get(type) || []
        ).flatMap((row) => {
            const side = PcbScene3dCircuitJsonSourceLayer.solderMaskSide(row)
            return side
                ? PcbScene3dCircuitJsonMaskOpeningBuilder.#shape(row, side)
                : []
        })
        return {
            ...(maskOpenings.length ? { maskOpenings } : {}),
            ...PcbScene3dCircuitJsonCopperTextBuilder.maskDetail(
                index,
                conventions
            )
        }
    }

    /**
     * Builds the opening of one row.
     * @param {object} row Shape row.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {MaskOpening[]} Nothing for rows without an area.
     */
    static #shape(row, side) {
        const isRect = row.type.endsWith('_rect')
        const source = isRect
            ? PcbScene3dCircuitJsonMaskOpeningBuilder.#corners(row)
            : row.type === 'pcb_note_line'
              ? [
                    { x: row.x1, y: row.y1 },
                    { x: row.x2, y: row.y2 }
                ]
              : row.route || row.points || []
        const points = source
            .map((point) => ({
                x: CircuitJsonUnits.mmToMil(point?.x, NaN),
                y: CircuitJsonUnits.mmToMil(point?.y, NaN)
            }))
            .filter(({ x, y }) => Number.isFinite(x + y))
        const width =
            row.has_stroke === false
                ? 0
                : CircuitJsonUnits.mmToMil(row.stroke_width, 0)
        const isFilled = (row.fill ?? row.is_filled) === true
        if (!points.length || !(isFilled || width > 0)) return []

        return [{ side, points, isFilled, width }]
    }

    /**
     * Resolves the closed outline of a rectangle row in millimeters.
     * @param {{ center?: { x: number, y: number }, width?: number, height?: number, corner_radius?: number, ccw_rotation?: number }} row Rectangle row.
     * @returns {{ x: number, y: number }[]}
     */
    static #corners(row) {
        const width = Number(row.width)
        const height = Number(row.height)
        if (!(width > 0 && height > 0)) return []
        const radius = Math.min(
            Math.max(Number(row.corner_radius) || 0, 0),
            width / 2,
            height / 2
        )
        const steps = radius > 0 ? CORNER_STEPS : 0
        const corners = [0, 1, 2, 3].flatMap((corner) => {
            const signX = corner === 0 || corner === 3 ? 1 : -1
            const signY = corner < 2 ? 1 : -1
            return Array.from({ length: steps + 1 }, (_, step) => {
                const angle =
                    ((corner + (steps ? step / steps : 0)) * Math.PI) / 2
                const [x, y] = PcbScene3dPadOutline.rotate(
                    [
                        signX * (width / 2 - radius) + Math.cos(angle) * radius,
                        signY * (height / 2 - radius) + Math.sin(angle) * radius
                    ],
                    Number(row.ccw_rotation || 0)
                )
                return {
                    x: Number(row.center?.x) + x,
                    y: Number(row.center?.y) + y
                }
            })
        })
        return [...corners, corners[0]]
    }
}
