import { CircuitJsonUnits } from 'circuitjson-toolkit'

/** Reads the optional measured package of a PCB row without moving its model anchor. */
export class PcbScene3dCircuitJsonFabricationBody {
    /**
     * A fabrication drawing states the center on the board and dimensions
     * along the local axes of the component. All input lengths are in mm.
     * @param {object} part PCB component row.
     * @param {object} board Render board in mil.
     * @param {object} component Anchored scene component.
     * @returns {object|null} Measured placeholder, or null to measure the pads.
     */
    static read(part, board, component) {
        const measurement = part?.fabrication_body
        if (!measurement || component.doNotPopulate) return null
        const {
            center,
            size,
            family,
            pin_grid: grid,
            passive_chip: passive
        } = measurement
        if (
            ![size?.x, size?.y, size?.z].every(
                (n) => Number.isFinite(n) && n > 0
            ) ||
            ![center?.x, center?.y].every(Number.isFinite)
        )
            return null
        const width = CircuitJsonUnits.mmToMil(size.x)
        const depth = CircuitJsonUnits.mmToMil(size.y)
        const height = CircuitJsonUnits.mmToMil(size.z)
        const { x, y } = CircuitJsonUnits.pointMmToMil(center)
        if (![width, depth, height, x, y].every(Number.isFinite)) return null
        const body = {
            family: typeof family === 'string' ? family : 'generic',
            sizeMil: { width, depth, height }
        }
        if (
            grid &&
            [1, 2].includes(grid.rows) &&
            Number.isInteger(grid.count) &&
            grid.count >= grid.rows &&
            grid.count <= 160 &&
            grid.count % grid.rows === 0 &&
            Number.isFinite(grid.pitch) &&
            grid.pitch >= 1.016 &&
            grid.rows * grid.pitch <= size.x + 0.0254 &&
            (grid.count / grid.rows) * grid.pitch <= size.y + 0.0254
        ) {
            body.footprintModel = {
                style: 'pin-header',
                rowCount: grid.rows,
                pinCount: grid.count,
                pinPitchMil: CircuitJsonUnits.mmToMil(grid.pitch)
            }
        } else if (passive === true) {
            body.footprintModel = { style: 'passive-chip' }
        }
        const lift = (board.thicknessMil + height) / 2
        return {
            body,
            positionMil: {
                x: x - board.centerX,
                y: y - board.centerY,
                z: component.mountSide === 'bottom' ? -lift : lift
            },
            boardPositionMil: { x, y, z: 0 }
        }
    }
}
