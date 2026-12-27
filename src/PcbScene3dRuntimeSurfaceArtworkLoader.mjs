import { PcbScene3dSurfaceStack } from './PcbScene3dSurfaceStack.mjs'
import { PcbScene3dInkClipper } from './PcbScene3dInkClipper.mjs'
import { PcbScene3dInkProfile } from './PcbScene3dInkProfile.mjs'
import { PcbScene3dInkFinish } from './PcbScene3dInkFinish.mjs'
import { PcbScene3dFrameBudget } from './PcbScene3dFrameBudget.mjs'
import { PcbScene3dMeshMerger } from './PcbScene3dMeshMerger.mjs'
import { PcbScene3dSilkscreenChunkedFactory } from './PcbScene3dSilkscreenChunkedFactory.mjs'
import { PcbScene3dTrueTypeTextFactory } from './PcbScene3dTrueTypeTextFactory.mjs'

// Temporary safe plane until the copper has finished loading.
const HEIGHTS_MIL = {
    silkscreen: PcbScene3dSurfaceStack.inkPlane,
    paste: PcbScene3dSurfaceStack.paste
}

/**
 * Loads deferred surface artwork groups into the runtime scene.
 */
export class PcbScene3dRuntimeSurfaceArtworkLoader {
    /**
     * Builds and attaches the silkscreen and the solder paste of a scene.
     * @param {object} options Loader options.
     * @param {any} options.three Three.js namespace.
     * @param {Map<string, any>} options.groups Groups of the scene by name.
     * @param {any} options.sceneDescription Scene description.
     * @param {(x: number, y: number) => { x: number, y: number }} options.normalizePoint Coordinate normalizer.
     * @param {() => boolean} options.shouldContinue Continuation guard.
     * @param {((row: object) => void) | undefined} [options.onProgress] Progress observer.
     * @returns {Promise<boolean>} Whether anything was attached.
     */
    static async loadAll({ groups, sceneDescription, ...options }) {
        const { silkscreen, paste, embeddedFonts } = sceneDescription.detail
        const faceZ = sceneDescription.board.thicknessMil / 2
        const overlays = [
            { stage: 'silkscreen', artwork: silkscreen || {} },
            { stage: 'paste', artwork: paste }
        ]
        let didLoad = false
        for (const { stage, artwork } of overlays) {
            if (artwork == null) continue
            const z = faceZ + HEIGHTS_MIL[stage]
            const loaded = PcbScene3dRuntimeSurfaceArtworkLoader.load({
                ...options,
                stage,
                artwork,
                board: sceneDescription.board,
                detail: sceneDescription.detail,
                embeddedFonts,
                group: groups.get(stage),
                topZ: z,
                bottomZ: -z,
                // Only the silkscreen has texts.
                prepareFonts: stage === 'silkscreen'
            })
            didLoad = (await loaded) || didLoad
        }
        return didLoad
    }

    /**
     * Builds and attaches one surface artwork group.
     * @param {object} options Loader options.
     * @param {any} options.three Three.js namespace.
     * @param {any} options.group Target group.
     * @param {object} [options.detail] Drills that can notch the outline.
     * @param {object} [options.board] Board contours for the print.
     * @param {object} options.artwork Side-specific artwork detail.
     * @param {number} options.topZ Top-side center Z.
     * @param {number} options.bottomZ Bottom-side center Z.
     * @param {(x: number, y: number) => { x: number, y: number }} options.normalizePoint Coordinate normalizer.
     * @param {() => boolean} options.shouldContinue Continuation guard.
     * @param {string} [options.stage] Name of the group in progress rows.
     * @param {((row: object) => void) | undefined} [options.onProgress] Progress observer.
     * @param {boolean} [options.prepareFonts] Whether to prepare embedded fonts.
     * @param {object[]} [options.embeddedFonts] Embedded font descriptors.
     * @returns {Promise<boolean> | boolean}
     */
    static load(options) {
        if (
            !options?.group ||
            options.group.children.length ||
            options.artwork == null
        ) {
            return false
        }

        if (
            !PcbScene3dRuntimeSurfaceArtworkLoader.#hasArtwork(options.artwork)
        ) {
            PcbScene3dRuntimeSurfaceArtworkLoader.#buildGroup(options)
            return false
        }

        return (
            options.prepareFonts
                ? PcbScene3dTrueTypeTextFactory.prepareEmbeddedFonts(
                      options.embeddedFonts || []
                  )
                : Promise.resolve()
        )
            .then(() =>
                PcbScene3dRuntimeSurfaceArtworkLoader.#buildGroup(options)
            )
            .then((detailGroup) => {
                if (!options.shouldContinue() || !detailGroup.children.length) {
                    return false
                }

                const artwork = PcbScene3dMeshMerger.merge(
                    options.three,
                    detailGroup
                )
                if (options.stage === 'silkscreen') {
                    artwork.traverse(PcbScene3dInkFinish.apply)
                }
                options.group.add(artwork)
                return true
            })
    }

    /**
     * Builds one overlay group.
     * @param {object} options Loader options.
     * @returns {Promise<any> | any}
     */
    static #buildGroup(options) {
        const budget = new PcbScene3dFrameBudget()
        return PcbScene3dSilkscreenChunkedFactory.buildGroup(
            options.three,
            options.artwork || {},
            options.topZ,
            options.bottomZ,
            options.normalizePoint,
            {
                clipper:
                    options.stage === 'silkscreen' &&
                    PcbScene3dRuntimeSurfaceArtworkLoader.#hasArtwork(
                        options.artwork
                    )
                        ? PcbScene3dInkClipper.prepare(
                              options.three,
                              options.board,
                              options.detail,
                              options.normalizePoint
                          )
                        : undefined,
                profile:
                    options.stage === 'silkscreen' &&
                    options.three.MeshStandardMaterial &&
                    options.three.BufferGeometry?.prototype.setIndex
                        ? PcbScene3dInkProfile
                        : undefined,
                onProgress:
                    options.onProgress &&
                    ((completed, total) =>
                        options.onProgress({
                            stage: options.stage,
                            completed,
                            total
                        })),
                shouldContinue: options.shouldContinue,
                yieldToMain: () => budget.pause()
            }
        )
    }

    /**
     * Checks whether surface artwork has drawable records.
     * @param {{ top?: object, bottom?: object }} artwork Surface artwork.
     * @returns {boolean}
     */
    static #hasArtwork(artwork) {
        return ['top', 'bottom'].some((side) =>
            ['tracks', 'arcs', 'fills', 'texts'].some(
                (recordKey) => (artwork?.[side]?.[recordKey] || []).length > 0
            )
        )
    }
}
