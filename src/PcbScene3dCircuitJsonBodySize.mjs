import { CircuitJsonUnits } from 'circuitjson-toolkit'

const DEFAULT_HEIGHT_MM = 60 / 39.37007874015748
const LEAST_SIDE_MIL = 20
const LEAST_HEIGHT_MIL = 10

/**
 * Reads the size that CircuitJSON rows state for the body of a part.
 */
export class PcbScene3dCircuitJsonBodySize {
    /**
     * Resolves fallback body dimensions for one component.
     * @param {object} component PCB component element.
     * @param {object | null} externalPlacement External placement metadata.
     * @param {object | null} cadComponent CAD component element.
     * @returns {{ width: number, depth: number, height: number }}
     */
    static resolve(component, externalPlacement, cadComponent) {
        const boundingSize = PcbScene3dCircuitJsonBodySize.#boundingSize(
            externalPlacement,
            cadComponent
        )
        const width =
            PcbScene3dCircuitJsonBodySize.#positiveNumber(boundingSize?.x) ||
            CircuitJsonUnits.mmToMil(component?.width, 2)
        const depth =
            PcbScene3dCircuitJsonBodySize.#positiveNumber(boundingSize?.y) ||
            CircuitJsonUnits.mmToMil(component?.height, 1.2)
        const height =
            PcbScene3dCircuitJsonBodySize.#positiveNumber(boundingSize?.z) ||
            CircuitJsonUnits.mmToMil(
                component?.component_height,
                DEFAULT_HEIGHT_MM
            )

        return {
            width: Math.max(width, LEAST_SIDE_MIL),
            depth: Math.max(depth, LEAST_SIDE_MIL),
            height: Math.max(height, LEAST_HEIGHT_MIL)
        }
    }

    /**
     * Tells whether the rows state how long and wide the part is.
     * @param {object} component PCB component element.
     * @param {object | null} externalPlacement External placement metadata.
     * @param {object | null} cadComponent CAD component element.
     * @returns {boolean}
     */
    static isStated(component, externalPlacement, cadComponent) {
        const boundingSize = PcbScene3dCircuitJsonBodySize.#boundingSize(
            externalPlacement,
            cadComponent
        )
        return [
            boundingSize?.x || component?.width,
            boundingSize?.y || component?.height
        ].every(
            (length) =>
                PcbScene3dCircuitJsonBodySize.#positiveNumber(length) > 0
        )
    }

    /**
     * Converts a model size object from millimeters to mils.
     * @param {object | undefined} size Size metadata.
     * @returns {{ x: number, y: number, z: number } | null}
     */
    static fromMm(size) {
        const x = size?.x ?? size?.width
        const y = size?.y ?? size?.height
        const z = size?.z ?? size?.depth
        if (
            !Number.isFinite(Number(x)) &&
            !Number.isFinite(Number(y)) &&
            !Number.isFinite(Number(z))
        ) {
            return null
        }

        return {
            x: CircuitJsonUnits.mmToMil(x, 0),
            y: CircuitJsonUnits.mmToMil(y, 0),
            z: CircuitJsonUnits.mmToMil(z, 0)
        }
    }

    /**
     * Resolves the box that the CAD rows state for a model.
     * @param {object | null} externalPlacement External placement metadata.
     * @param {object | null} cadComponent CAD component element.
     * @returns {{ x: number, y: number, z: number } | null}
     */
    static #boundingSize(externalPlacement, cadComponent) {
        return (
            externalPlacement?.boundingBoxSizeMil ||
            PcbScene3dCircuitJsonBodySize.fromMm(
                cadComponent?.model_size || cadComponent?.size
            )
        )
    }

    /**
     * Returns a positive finite number or zero.
     * @param {unknown} value Candidate value.
     * @returns {number}
     */
    static #positiveNumber(value) {
        const number = Number(value)
        return Number.isFinite(number) && number > 0 ? number : 0
    }
}
