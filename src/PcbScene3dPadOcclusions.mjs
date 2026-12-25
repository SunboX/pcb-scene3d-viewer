import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbScene3dPadCopperSide } from './PcbScene3dPadCopperSide.mjs'
import { PcbScene3dPadFactory } from './PcbScene3dPadFactory.mjs'
import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'
import { PcbScene3dPadSurfaceShape } from './PcbScene3dPadSurfaceShape.mjs'

/**
 * Tells where bare pads hide the copper that solder mask covers. That copper
 * reaches a little below each pad, so its ends never show beside the pad.
 */
export class PcbScene3dPadOcclusions {
    static #UNDERLAP_MIL = 6
    /** Pads with an outline of their own can have narrow parts. */
    static #OUTLINE_UNDERLAP_MIL = 1
    /** Narrower areas would only divide the copper into more pieces. */
    static #MIN_SIZE_MIL = 1

    /**
     * Resolves the hidden areas of one board face.
     * @param {object[] | undefined} pads Normalized pads.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {{ x: number, y: number }[][]} Outlines in board coordinates.
     */
    static resolve(pads, side) {
        // Boards have thousands of pads but only few different ones.
        const shapes = new Map()
        const areas = []
        for (const pad of Array.isArray(pads) ? pads : []) {
            if (!PcbScene3dPadOcclusions.#isBare(pad, side)) continue

            const spec = PcbScene3dPadFactory.resolvePadSurfaceSpec(pad, side)
            const key =
                spec.regions ||
                [spec.kind, spec.width, spec.height, spec.cornerRadius].join()
            let shape = shapes.get(key)
            if (!shape) {
                shape = PcbScene3dPadOcclusions.#shape(spec)
                shapes.set(key, shape)
            }
            for (const loop of shape) {
                areas.push(PcbScene3dPadOutline.placeLoop(pad, loop, spec))
            }
        }
        return areas
    }

    /**
     * Returns true when a pad shows its copper on one board face.
     * @param {object} pad Normalized pad.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {boolean}
     */
    static #isBare(pad, side) {
        const isOpen =
            side === 'bottom'
                ? pad?.hasBottomSolderMaskOpening
                : pad?.hasTopSolderMaskOpening
        return isOpen !== false && PcbScene3dPadCopperSide.reaches(pad, side)
    }

    /**
     * Resolves the hidden area of one pad face around its middle.
     * @param {{ width: number, height: number, kind: string, cornerRadius: number, regions?: number[][][][] }} spec Pad face.
     * @returns {number[][][]} Loops without inner ones.
     */
    static #shape(spec) {
        if (spec.regions) {
            return PcbScene3dPadOutline.polygons(
                PcbScene3dPadOutline.inset(
                    spec.regions,
                    PcbScene3dPadOcclusions.#OUTLINE_UNDERLAP_MIL
                )
            )
        }

        const underlap = PcbScene3dPadOcclusions.#UNDERLAP_MIL
        const width = spec.width - underlap * 2
        const height = spec.height - underlap * 2
        const shortest = Math.min(width, height)
        if (!(shortest >= PcbScene3dPadOcclusions.#MIN_SIZE_MIL)) return []

        return [
            PcbAssemblyMeshUtils.cleanLoop(
                PcbScene3dPadSurfaceShape.roundedLoop(
                    width,
                    height,
                    spec.kind === 'circle'
                        ? shortest / 2
                        : spec.cornerRadius - underlap
                )
            )
        ]
    }
}
