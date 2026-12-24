import { PcbScene3dModelContent } from './PcbScene3dModelContent.mjs'
import { PcbScene3dModelLoadCost } from './PcbScene3dModelLoadCost.mjs'

/**
 * Orders external 3D model placements so visible progress starts quickly.
 */
export class PcbScene3dExternalModelLoadOrder {
    /**
     * Sorts placements by estimated import cost while preserving stable ties.
     * @param {any[]} placements External model placements.
     * @returns {any[]}
     */
    static sort(placements) {
        if (!Array.isArray(placements)) {
            return []
        }

        return placements
            .map((placement, index) => ({
                placement,
                index,
                weight: PcbScene3dExternalModelLoadOrder.#resolveWeight(
                    placement
                )
            }))
            .sort((left, right) => {
                if (left.weight !== right.weight) {
                    return left.weight - right.weight
                }

                return left.index - right.index
            })
            .map((entry) => entry.placement)
    }

    /**
     * Resolves one placement's import-cost estimate. Models whose size is not
     * known yet come last.
     * @param {{ externalModel?: object }} placement External model placement.
     * @returns {number}
     */
    static #resolveWeight(placement) {
        const model = placement?.externalModel

        return PcbScene3dModelContent.localSize(model) > 0
            ? PcbScene3dModelLoadCost.ofModel(model)
            : Number.POSITIVE_INFINITY
    }
}
