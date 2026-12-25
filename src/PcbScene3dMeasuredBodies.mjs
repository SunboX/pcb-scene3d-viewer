import { PcbAssemblySceneFrame } from './PcbAssemblySceneFrame.mjs'
import { PcbScene3dCircuitJsonLayer } from './PcbScene3dCircuitJsonLayer.mjs'
import { PcbScene3dPadCorners } from './PcbScene3dPadCorners.mjs'

const LARGEST_HEIGHT_MIL = 60

/**
 * Measures the simple bodies of parts whose rows state no size. Boards of KiCad
 * only tell where the pads and holes of a part lie, so its body covers them.
 */
export class PcbScene3dMeasuredBodies {
    #board
    #frame
    #partsById = new Map()

    /**
     * Collects the pads and holes of every part.
     * @param {{ elementsByType: Map<string, object[]> }} index CircuitJSON index.
     * @param {object[]} pads Pad details in the order of their rows: SMT pads, plated holes, other holes. SMT pads on inner layers have none.
     * @param {{ centerX: number, centerY: number, thicknessMil: number }} board Render board.
     * @param {{ yAxis: string, componentRotation: string }} conventions Row conventions.
     */
    constructor(index, pads, board, conventions) {
        this.#board = board
        this.#frame = PcbAssemblySceneFrame.resolve(conventions)
        const rows = ['pcb_smtpad', 'pcb_plated_hole', 'pcb_hole']
            .flatMap((type) => index.elementsByType.get(type) || [])
            .filter(
                ({ type, layer }) =>
                    type !== 'pcb_smtpad' ||
                    !PcbScene3dCircuitJsonLayer.isInner(layer)
            )
        rows.forEach((row, rowIndex) => {
            const partId = String(row?.pcb_component_id || '')
            if (!partId) return

            const part = this.#partsById.get(partId) || {
                corners: [],
                pins: new Set()
            }
            part.corners.push(...PcbScene3dPadCorners.resolve(pads[rowIndex]))
            if (row.type !== 'pcb_hole') {
                part.pins.add(
                    row.pcb_port_id || row.port_hints?.[0] || rowIndex
                )
            }
            this.#partsById.set(partId, part)
        })
    }

    /**
     * Returns the component as its simple body is drawn.
     * @param {object} component Scene component.
     * @returns {object}
     */
    static drawn(component) {
        return component?.measuredBody
            ? { ...component, ...component.measuredBody }
            : component
    }

    /**
     * Resolves the fields that describe the simple body of one part. A part
     * without a model and with a single pin is a test point, a fiducial or a
     * mounting hole, which has no body. Its pads still tell where it lies.
     * @param {string} partId PCB component ID.
     * @param {{ mountSide?: string, rotationDeg?: number, externalModel?: object | null }} component Scene component.
     * @returns {{ renderFallbackBody?: false, measuredBody?: { body: { family: string, sizeMil: { width: number, depth: number, height: number } }, positionMil: { x: number, y: number, z: number }, boardPositionMil: { x: number, y: number, z: number } } }}
     */
    fieldsFor(partId, component) {
        const part = this.#partsById.get(partId)
        if (!part?.corners.length) return { renderFallbackBody: false }

        const angle =
            (PcbAssemblySceneFrame.componentRotationDeg(
                component,
                this.#frame
            ) *
                Math.PI) /
            180
        const { width, depth, center } = PcbScene3dMeasuredBodies.#extent(
            part.corners,
            angle
        )
        const hasBody = Boolean(component.externalModel) || part.pins.size > 1
        // A small part is flat as well and does not stand up like a tower.
        const height = hasBody ? Math.min(LARGEST_HEIGHT_MIL, width, depth) : 0
        const lift = this.#board.thicknessMil / 2 + height / 2

        return {
            ...(hasBody ? {} : { renderFallbackBody: false }),
            measuredBody: {
                body: { family: 'chip', sizeMil: { width, depth, height } },
                positionMil: {
                    x: center.x - this.#board.centerX,
                    y: center.y - this.#board.centerY,
                    z: component.mountSide === 'bottom' ? -lift : lift
                },
                boardPositionMil: { ...center, z: 0 }
            }
        }
    }

    /**
     * Measures points in the axes of a turned part.
     * @param {{ x: number, y: number }[]} points Points on the board.
     * @param {number} angle Turn of the part in radians, from `x` towards `y`.
     * @returns {{ width: number, depth: number, center: { x: number, y: number } }} Size in the axes of the part and middle on the board.
     */
    static #extent(points, angle) {
        const box = {
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity
        }
        points.forEach((point) => {
            const { x, y } = PcbScene3dMeasuredBodies.#turned(point, -angle)
            box.minX = Math.min(box.minX, x)
            box.minY = Math.min(box.minY, y)
            box.maxX = Math.max(box.maxX, x)
            box.maxY = Math.max(box.maxY, y)
        })

        return {
            width: box.maxX - box.minX,
            depth: box.maxY - box.minY,
            center: PcbScene3dMeasuredBodies.#turned(
                { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 },
                angle
            )
        }
    }

    /**
     * Turns a point around the origin.
     * @param {{ x: number, y: number }} point Point.
     * @param {number} angle Angle in radians, from `x` towards `y`.
     * @returns {{ x: number, y: number }}
     */
    static #turned(point, angle) {
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        return {
            x: point.x * cos - point.y * sin,
            y: point.x * sin + point.y * cos
        }
    }
}
