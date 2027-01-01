import { PcbScene3dCircuitJsonAdapter } from './PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dDrawnMaskOpenings } from './PcbScene3dDrawnMaskOpenings.mjs'
import { PcbScene3dExternalPlacementDefaults } from './PcbScene3dExternalPlacementDefaults.mjs'

/** Prepares the same scene for standalone runtimes and controller hosts. */
export class PcbScene3dRenderModel {
    /**
     * @param {any} sceneDescription Scene description or CircuitJSON model.
     * @param {object} [options] Options forwarded to CircuitJSON adaptation.
     * @returns {any} Scene with placement defaults and with the vias opened that lie in drawn mask openings.
     */
    static normalize(sceneDescription, options) {
        const normalizedScene =
            PcbScene3dCircuitJsonAdapter.isDirectCircuitJsonModel(
                sceneDescription
            )
                ? PcbScene3dCircuitJsonAdapter.build(sceneDescription, options)
                : sceneDescription
        return PcbScene3dDrawnMaskOpenings.applyToVias(
            PcbScene3dExternalPlacementDefaults.apply(normalizedScene)
        )
    }
}
