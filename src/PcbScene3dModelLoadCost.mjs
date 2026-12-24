import { PcbScene3dModelContent } from './PcbScene3dModelContent.mjs'
import { PcbScene3dModelIdentity } from './PcbScene3dModelIdentity.mjs'

/** Formats that already contain triangles. The others describe their shapes. */
const TRIANGLE_FORMATS = new Set(['3mf', 'glb', 'gltf', 'obj', 'stl'])

/**
 * Estimates how long external models take to load, in milliseconds on a
 * typical computer. The constants were measured with the 117 component models
 * of four boards.
 */
export class PcbScene3dModelLoadCost {
    static #MODEL_MS = 20
    static #PLACEMENT_MS = 1
    // The view only notices that there is nothing to load.
    static #MISSING_MS = 0.1
    static #SHAPES_MS_PER_MEGABYTE = 200
    static #TRIANGLES_MS_PER_MEGABYTE = 20
    // The size of a file that must be downloaded first is not known.
    static #TYPICAL_BYTES = 200000

    /**
     * Estimates the time of each placement. Only the first placement of a model
     * loads it. The others show a copy.
     * @param {{ externalModel?: object }[]} placements Placements in the order in which they load.
     * @param {object} [options] Model loading policy.
     * @returns {number[]}
     */
    static ofPlacements(placements, options = {}) {
        const loaded = new Set()

        return placements.map((placement) => {
            const model = placement?.externalModel
            const load = PcbScene3dModelLoadCost.ofModel(model, options)
            if (!load) return PcbScene3dModelLoadCost.#MISSING_MS

            const identity = PcbScene3dModelIdentity.resolve(model)
            const isCopy = loaded.has(identity)
            loaded.add(identity)
            return PcbScene3dModelLoadCost.#PLACEMENT_MS + (isCopy ? 0 : load)
        })
    }

    /**
     * Estimates the time of one model.
     * @param {any} model External model metadata.
     * @param {object} [options] Model loading policy.
     * @returns {number} Zero when there is no content to load.
     */
    static ofModel(model, options = {}) {
        if (!PcbScene3dModelContent.isAvailable(model, options)) return 0

        const bytes =
            PcbScene3dModelContent.localSize(model) ||
            PcbScene3dModelLoadCost.#TYPICAL_BYTES
        const format = String(model?.format || '').toLowerCase()
        const msPerMegabyte = TRIANGLE_FORMATS.has(format)
            ? PcbScene3dModelLoadCost.#TRIANGLES_MS_PER_MEGABYTE
            : PcbScene3dModelLoadCost.#SHAPES_MS_PER_MEGABYTE

        return PcbScene3dModelLoadCost.#MODEL_MS + (msPerMegabyte * bytes) / 1e6
    }
}
