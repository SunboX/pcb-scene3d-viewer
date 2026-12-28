import { PcbScene3dBoardMaterialPalette } from './PcbScene3dBoardMaterialPalette.mjs'
import { PcbScene3dBoardShapeFactory } from './PcbScene3dBoardShapeFactory.mjs'
import { PcbScene3dCopperDetailFilter } from './PcbScene3dCopperDetailFilter.mjs'
import { PcbScene3dCopperDrillCutoutBuilder } from './PcbScene3dCopperDrillCutoutBuilder.mjs'
import { PcbScene3dCopperFactory } from './PcbScene3dCopperFactory.mjs'
import { PcbScene3dDrillPathFactory } from './PcbScene3dDrillPathFactory.mjs'
import { PcbScene3dMaskCoveredCopperMaterial } from './PcbScene3dMaskCoveredCopperMaterial.mjs'
import { PcbScene3dPadOcclusions } from './PcbScene3dPadOcclusions.mjs'
import { PcbScene3dViaFactory } from './PcbScene3dViaFactory.mjs'

/**
 * Builds deferred copper-detail groups for the 3D runtime.
 */
export class PcbScene3dCopperDetailGroupBuilder {
    /**
     * Builds visible exposed and mask-covered copper detail.
     * @param {any} THREE Three.js namespace.
     * @param {object} sceneDescription Scene description.
     * @param {number} topZ Top copper center Z.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizePoint
     * @returns {any}
     */
    static build(THREE, sceneDescription, topZ, normalizePoint, onProgress) {
        const group = new THREE.Group()
        const drillCutouts = [
            ...PcbScene3dCopperDrillCutoutBuilder.resolve(
                sceneDescription?.detail
            ),
            ...PcbScene3dCopperDetailGroupBuilder.#resolveBoardCutouts(
                sceneDescription?.board
            )
        ]
        const coveredVias =
            PcbScene3dCopperDetailFilter.resolveCoveredStandaloneVias(
                sceneDescription
            )
        const coveredGroup =
            PcbScene3dCopperDetailGroupBuilder.#buildCoveredGroup(
                THREE,
                sceneDescription,
                topZ,
                normalizePoint,
                drillCutouts,
                onProgress,
                coveredVias
            )
        const coveredViaGroup =
            PcbScene3dCopperDetailGroupBuilder.#buildCoveredViaGroup(
                THREE,
                sceneDescription,
                normalizePoint,
                coveredVias
            )
        // A drilled land can sit at a different height on each face.
        // Pass the actual outer planes to its sleeve before instancing.
        const padFaces = new Map()
        const exposedGroup =
            PcbScene3dCopperDetailGroupBuilder.#buildExposedGroup(
                THREE,
                sceneDescription,
                topZ,
                normalizePoint,
                drillCutouts,
                onProgress,
                padFaces
            )
        const viaGroup = PcbScene3dCopperDetailGroupBuilder.#buildViaGroup(
            THREE,
            sceneDescription,
            normalizePoint,
            padFaces
        )

        ;[coveredGroup, coveredViaGroup, exposedGroup, viaGroup]
            .filter((child) => child.children.length)
            .forEach((child) => group.add(child))

        return group
    }

    /**
     * Builds traces covered by solder mask.
     * @param {any} THREE Three.js namespace.
     * @param {object} sceneDescription Scene description.
     * @param {number} topZ Top copper center Z.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizePoint
     * @param {{ x: number, y: number }[][]} drillCutouts Board drill cutouts.
     * @param {Function} onProgress Progress observer.
     * @param {object[]} coveredVias Annuli supplied separately from routed copper.
     * @returns {any}
     */
    static #buildCoveredGroup(
        THREE,
        sceneDescription,
        topZ,
        normalizePoint,
        drillCutouts,
        onProgress,
        coveredVias
    ) {
        return PcbScene3dCopperFactory.buildMaskCoveredGroup(
            THREE,
            PcbScene3dCopperDetailFilter.resolveCoveredByMask(sceneDescription),
            topZ,
            -topZ,
            normalizePoint,
            {
                ...PcbScene3dCopperDetailGroupBuilder.#coveredCopperMaterialOptions(
                    sceneDescription
                ),
                drillCutouts,
                onProgress,
                drillDetail: sceneDescription?.detail,
                unionCoveredLayerPrimitives:
                    PcbScene3dCopperDetailGroupBuilder.#usesGerberLayerUnion(
                        sceneDescription
                    ),
                occlusionCutoutsMatchMeshes: true,
                occlusionCutouts: PcbScene3dPadOcclusions.openings(
                    sceneDescription?.detail,
                    new Set(coveredVias)
                )
            }
        )
    }

    /**
     * Builds solder-mask-covered via annuli.
     * @param {any} THREE Three.js namespace.
     * @param {object} sceneDescription Scene description.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizePoint
     * @param {object[]} vias Vias with at least one masked annulus.
     * @returns {any}
     */
    static #buildCoveredViaGroup(
        THREE,
        sceneDescription,
        normalizePoint,
        vias
    ) {
        if (!vias.length) {
            return new THREE.Group()
        }

        const options = this.#coveredCopperMaterialOptions(sceneDescription)
        const surfaceMaterial = PcbScene3dMaskCoveredCopperMaterial.build(
            THREE,
            options
        )
        return PcbScene3dViaFactory.buildGroup(
            THREE,
            vias,
            sceneDescription?.board?.thicknessMil,
            normalizePoint,
            { surfaceMaterial }
        )
    }

    /**
     * Checks whether the source format represents copper as Gerber polarity union.
     * @param {object | undefined} sceneDescription Scene description.
     * @returns {boolean}
     */
    static #usesGerberLayerUnion(sceneDescription) {
        return (
            String(sceneDescription?.sourceFormat || '').toLowerCase() ===
            'gerber'
        )
    }

    /**
     * Builds exposed copper detail.
     * @param {any} THREE Three.js namespace.
     * @param {object} sceneDescription Scene description.
     * @param {number} topZ Top copper center Z.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizePoint
     * @param {{ x: number, y: number }[][]} drillCutouts Board drill cutouts.
     * @param {Function} onProgress Progress observer.
     * @param {Map} padFaces Outward distances by drill and side.
     * @returns {any}
     */
    static #buildExposedGroup(
        THREE,
        sceneDescription,
        topZ,
        normalizePoint,
        drillCutouts,
        onProgress,
        padFaces
    ) {
        return PcbScene3dCopperFactory.buildGroup(
            THREE,
            PcbScene3dCopperDetailFilter.resolve(sceneDescription),
            topZ,
            -topZ,
            normalizePoint,
            {
                coordinateSystem: sceneDescription?.coordinateSystem,
                drillCutouts,
                onProgress,
                padFaces,
                drillDetail: sceneDescription?.detail
            }
        )
    }

    /**
     * Builds exposed via and through-hole barrel detail.
     * @param {any} THREE Three.js namespace.
     * @param {object} sceneDescription Scene description.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizePoint
     * @param {Map} padFaces Outward distances by drill and side.
     * @returns {any}
     */
    static #buildViaGroup(THREE, sceneDescription, normalizePoint, padFaces) {
        if (
            !PcbScene3dCopperDetailFilter.shouldRenderStandaloneVias(
                sceneDescription
            )
        ) {
            return new THREE.Group()
        }

        return PcbScene3dViaFactory.buildGroup(
            THREE,
            PcbScene3dCopperDetailGroupBuilder.#withoutOpenBarrels(
                THREE,
                PcbScene3dCopperDetailFilter.resolveStandaloneVias(
                    sceneDescription
                ),
                sceneDescription,
                normalizePoint
            ),
            sceneDescription?.board?.thicknessMil,
            normalizePoint,
            { padFaces }
        )
    }

    /**
     * Leaves out the barrels of pads whose drill shares its opening with the
     * board edge or with another hole. They would stand in the middle of it. The
     * walls of the board are copper there.
     * @param {any} THREE Three.js namespace.
     * @param {any[]} vias Vias and barrels of pads.
     * @param {object} sceneDescription Scene description.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizePoint
     * @returns {any[]}
     */
    static #withoutOpenBarrels(THREE, vias, sceneDescription, normalizePoint) {
        if (!vias.some(({ barrelOnly }) => barrelOnly)) return vias

        const openDrillKeys = PcbScene3dBoardShapeFactory.openDrillKeys(
            THREE,
            sceneDescription?.board,
            sceneDescription?.detail,
            normalizePoint
        )
        return vias.filter(
            (via) =>
                !via.barrelOnly ||
                !openDrillKeys.has(PcbScene3dDrillPathFactory.circleKey(via))
        )
    }

    /**
     * Resolves explicit through-board cutouts that copper detail must not cover.
     * @param {{ cutouts?: any[] } | undefined} board Board metadata.
     * @returns {{ x: number, y: number }[][]}
     */
    static #resolveBoardCutouts(board) {
        return (Array.isArray(board?.cutouts) ? board.cutouts : [])
            .map((cutout) =>
                PcbScene3dCopperDetailGroupBuilder.#resolveBoardCutoutPoints(
                    cutout
                )
            )
            .filter((points) => points.length >= 3)
    }

    /**
     * Resolves one explicit board cutout loop in source board coordinates.
     * @param {any} cutout Cutout source.
     * @returns {{ x: number, y: number }[]}
     */
    static #resolveBoardCutoutPoints(cutout) {
        const points = Array.isArray(cutout?.points)
            ? cutout.points
            : Array.isArray(cutout?.vertices)
              ? cutout.vertices
              : Array.isArray(cutout)
                ? cutout
                : []

        return points
            .map((point) => ({
                x: Number(point?.x ?? point?.[0]),
                y: Number(point?.y ?? point?.[1])
            }))
            .filter((point) => Number.isFinite(point.x + point.y))
    }

    /**
     * Resolves solder-mask material options for covered copper relief.
     * @param {object} sceneDescription Scene description.
     * @returns {import('./PcbScene3dBoardMaterialPalette.mjs').BoardColors & { solderMaskColor: number }}
     */
    static #coveredCopperMaterialOptions(sceneDescription) {
        const colors = sceneDescription?.board?.viewColors
        return {
            coveredTrackColor: colors?.coveredTrackColor,
            coveredFillColor: colors?.coveredFillColor,
            bottomCoveredTrackColor: colors?.bottomCoveredTrackColor,
            bottomCoveredFillColor: colors?.bottomCoveredFillColor,
            separateCoveredCopper: colors?.separateCoveredCopper === true,
            solderMaskColor: PcbScene3dBoardMaterialPalette.resolveSurfaceColor(
                sceneDescription?.board,
                {
                    hasBoardAssemblyModel: Boolean(
                        sceneDescription?.boardAssemblyModel
                    ),
                    sourceFormat: sceneDescription?.sourceFormat
                }
            )
        }
    }
}
