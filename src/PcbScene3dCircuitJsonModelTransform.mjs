import { CircuitJsonUnits } from 'circuitjson-toolkit'

const VRML_FORMAT = 'wrl'
const VRML_LIBRARY_UNIT_MM = 2.54
const GLTF_FORMAT = 'gltf'
const GLTF_UNIT_MM = 1000
const MM_TO_MIL = 1000 / 25.4

// The loader turns glTF files, whose `y` points up, into scene axes.
const GLTF_LOADED_DIRECTIONS = new Map([
    ['y+', 'z+'],
    ['y-', 'z-'],
    ['z+', 'y-'],
    ['z-', 'y+']
])

/**
 * Normalizes CAD component model placement hints from CircuitJSON.
 */
export class PcbScene3dCircuitJsonModelTransform {
    /**
     * Builds optional model-local transforms.
     * @param {object} cadComponent CAD component element.
     * @param {{ authoredFormat?: string, loadedFormat?: string }} [formats] Format the row refers to and format of the model that is loaded for it.
     * @returns {object | null}
     */
    static build(cadComponent, formats = {}) {
        const offset = cadComponent?.model_offset || cadComponent?.offset
        const rotation =
            cadComponent?.model_rotation || cadComponent?.model_rotation_deg
        const rawScale = cadComponent?.model_scale
        const unitScale = PcbScene3dCircuitJsonModelTransform.#unitScale(
            cadComponent,
            formats
        )
        const originPositionMil =
            PcbScene3dCircuitJsonModelTransform.#pointMmToMil(
                cadComponent?.model_origin_position
            )
        const originAlignment =
            PcbScene3dCircuitJsonModelTransform.#stringValue(
                cadComponent?.model_origin_alignment
            )
        const objectFit = PcbScene3dCircuitJsonModelTransform.#stringValue(
            cadComponent?.model_object_fit
        )
        const boardNormalDirection =
            PcbScene3dCircuitJsonModelTransform.#boardNormalDirection(
                cadComponent,
                formats
            )
        const targetSizeMil = PcbScene3dCircuitJsonModelTransform.#sizeMmToMil(
            cadComponent?.model_size || cadComponent?.size
        )

        if (
            !offset &&
            !rotation &&
            rawScale === undefined &&
            unitScale === 1 &&
            !originPositionMil &&
            !originAlignment &&
            !objectFit &&
            !boardNormalDirection &&
            !targetSizeMil
        ) {
            return null
        }

        return {
            offsetMil: PcbScene3dCircuitJsonModelTransform.#offsetMil(offset),
            rotationDeg:
                PcbScene3dCircuitJsonModelTransform.#rotationDeg(rotation),
            scale: PcbScene3dCircuitJsonModelTransform.#modelScale(
                rawScale,
                unitScale
            ),
            ...PcbScene3dCircuitJsonModelTransform.#optionalFields({
                originPositionMil,
                originAlignment,
                objectFit,
                boardNormalDirection,
                targetSizeMil
            })
        }
    }

    /**
     * Builds display metadata for a CAD component placement.
     * @param {object} cadComponent CAD component element.
     * @returns {{ bodyOpacity?: number }}
     */
    static displayMetadata(cadComponent) {
        const opacity =
            PcbScene3dCircuitJsonModelTransform.#displayOpacity(cadComponent)
        return opacity === null ? {} : { bodyOpacity: opacity }
    }

    /**
     * Builds optional transform fields from populated metadata.
     * @param {object} fields Candidate optional fields.
     * @returns {object}
     */
    static #optionalFields(fields) {
        return Object.fromEntries(
            Object.entries(fields).filter((entry) => entry[1] !== null)
        )
    }

    /**
     * Resolves model-local offset fields in mils.
     * @param {object | undefined} offset Offset source in millimeters.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #offsetMil(offset) {
        return {
            x: CircuitJsonUnits.mmToMil(offset?.x, 0),
            y: CircuitJsonUnits.mmToMil(offset?.y, 0),
            z: CircuitJsonUnits.mmToMil(offset?.z, 0)
        }
    }

    /**
     * Resolves model-local rotation fields.
     * @param {object | number | undefined} rotation Rotation metadata.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #rotationDeg(rotation) {
        if (typeof rotation === 'number') {
            return { x: 0, y: 0, z: Number(rotation || 0) }
        }

        return {
            x: Number(rotation?.x || 0),
            y: Number(rotation?.y || 0),
            z: Number(rotation?.z || 0)
        }
    }

    /**
     * Resolves the factor between the loaded coordinates and scene mils. The
     * loaders read STEP, STL, OBJ and 3MF as millimeters and glTF as meters and
     * convert both to mils. VRML files state no unit, so their plain numbers
     * are converted here.
     * @param {object} cadComponent CAD component element.
     * @param {{ authoredFormat?: string, loadedFormat?: string }} formats Model formats.
     * @returns {number}
     */
    static #unitScale(cadComponent, formats) {
        const { authored, loaded } =
            PcbScene3dCircuitJsonModelTransform.#formatFamilies(formats)
        const loadedUnitMm =
            { [VRML_FORMAT]: 1 / MM_TO_MIL, [GLTF_FORMAT]: GLTF_UNIT_MM }[
                loaded
            ] || 1
        // The stated unit belongs to the file the row refers to, and a row
        // without one means millimeters. A model of another format that stands
        // in for it counts in its own unit, which for VRML files of part
        // libraries is a tenth of an inch.
        const unitMm =
            loaded === authored
                ? PcbScene3dCircuitJsonModelTransform.#positiveFinite(
                      cadComponent?.model_unit_to_mm_scale_factor,
                      1
                  )
                : loaded === VRML_FORMAT
                  ? VRML_LIBRARY_UNIT_MM
                  : loadedUnitMm

        return unitMm / loadedUnitMm
    }

    /**
     * Resolves the direction that points away from the board, in the axes of
     * the loaded model.
     * @param {object} cadComponent CAD component element.
     * @param {{ authoredFormat?: string, loadedFormat?: string }} formats Model formats.
     * @returns {string | null}
     */
    static #boardNormalDirection(cadComponent, formats) {
        const direction = PcbScene3dCircuitJsonModelTransform.#stringValue(
            cadComponent?.model_board_normal_direction
        )
        const { authored, loaded } =
            PcbScene3dCircuitJsonModelTransform.#formatFamilies(formats)

        return direction && authored === GLTF_FORMAT && loaded === GLTF_FORMAT
            ? GLTF_LOADED_DIRECTIONS.get(direction.toLowerCase()) || direction
            : direction
    }

    /**
     * Resolves the format a row refers to and the one that is loaded for it.
     * @param {{ authoredFormat?: string, loadedFormat?: string }} formats Model formats.
     * @returns {{ authored: string, loaded: string }}
     */
    static #formatFamilies(formats) {
        const authored = PcbScene3dCircuitJsonModelTransform.#formatFamily(
            formats?.authoredFormat
        )
        const loaded = PcbScene3dCircuitJsonModelTransform.#formatFamily(
            formats?.loadedFormat
        )

        return { authored, loaded: loaded || authored }
    }

    /**
     * Resolves one name for formats that are known by several.
     * @param {unknown} format Model format.
     * @returns {string}
     */
    static #formatFamily(format) {
        const name = String(format || '')
            .trim()
            .toLowerCase()
        return (
            { stp: 'step', vrml: VRML_FORMAT, glb: GLTF_FORMAT }[name] || name
        )
    }

    /**
     * Normalizes model scale fields and unit scale.
     * @param {unknown} scale Scale metadata.
     * @param {number} unitScale Factor from model units to scene units.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #modelScale(scale, unitScale) {
        if (typeof scale === 'number') {
            const value = Number(scale) || 1
            return {
                x: value * unitScale,
                y: value * unitScale,
                z: value * unitScale
            }
        }

        return {
            x: (Number(scale?.x ?? 1) || 1) * unitScale,
            y: (Number(scale?.y ?? 1) || 1) * unitScale,
            z: (Number(scale?.z ?? 1) || 1) * unitScale
        }
    }

    /**
     * Converts an optional point from millimeters to mils.
     * @param {object | undefined} point Point metadata.
     * @returns {{ x: number, y: number, z: number } | null}
     */
    static #pointMmToMil(point) {
        if (
            !Number.isFinite(Number(point?.x)) &&
            !Number.isFinite(Number(point?.y)) &&
            !Number.isFinite(Number(point?.z))
        ) {
            return null
        }

        return {
            x: CircuitJsonUnits.mmToMil(point?.x, 0),
            y: CircuitJsonUnits.mmToMil(point?.y, 0),
            z: CircuitJsonUnits.mmToMil(point?.z, 0)
        }
    }

    /**
     * Converts optional model target size from millimeters to mils.
     * @param {object | undefined} size Size metadata.
     * @returns {{ x: number, y: number, z: number } | null}
     */
    static #sizeMmToMil(size) {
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
     * Resolves optional display opacity.
     * @param {object} cadComponent CAD component element.
     * @returns {number | null}
     */
    static #displayOpacity(cadComponent) {
        for (const value of [
            cadComponent?.bodyOpacity,
            cadComponent?.body_opacity,
            cadComponent?.model_opacity
        ]) {
            const opacity = Number(value)
            if (Number.isFinite(opacity) && opacity > 0 && opacity < 1) {
                return opacity
            }
        }

        return cadComponent?.show_as_translucent_model === true ? 0.5 : null
    }

    /**
     * Returns a non-empty string or null.
     * @param {unknown} value Candidate string value.
     * @returns {string | null}
     */
    static #stringValue(value) {
        const text = String(value || '').trim()
        return text ? text : null
    }

    /**
     * Returns a positive finite number or fallback.
     * @param {unknown} value Candidate value.
     * @param {number} fallback Fallback value.
     * @returns {number}
     */
    static #positiveFinite(value, fallback) {
        const number = Number(value)
        return Number.isFinite(number) && number > 0 ? number : fallback
    }
}
