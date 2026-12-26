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
    static #MAX_SILKSCREEN_OCCLUSION_SPAN_MIL = 500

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
        const coveredGroup =
            PcbScene3dCopperDetailGroupBuilder.#buildCoveredGroup(
                THREE,
                sceneDescription,
                topZ,
                normalizePoint,
                drillCutouts,
                onProgress
            )
        const coveredViaGroup =
            PcbScene3dCopperDetailGroupBuilder.#buildCoveredViaGroup(
                THREE,
                sceneDescription,
                normalizePoint
            )
        const exposedGroup =
            PcbScene3dCopperDetailGroupBuilder.#buildExposedGroup(
                THREE,
                sceneDescription,
                topZ,
                normalizePoint,
                drillCutouts,
                onProgress
            )
        const viaGroup = PcbScene3dCopperDetailGroupBuilder.#buildViaGroup(
            THREE,
            sceneDescription,
            normalizePoint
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
     * @returns {any}
     */
    static #buildCoveredGroup(
        THREE,
        sceneDescription,
        topZ,
        normalizePoint,
        drillCutouts,
        onProgress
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
                occlusionCutouts:
                    PcbScene3dCopperDetailGroupBuilder.#resolveCoveredCopperOcclusions(
                        sceneDescription?.detail
                    )
            }
        )
    }

    /**
     * Builds solder-mask-covered via annuli.
     * @param {any} THREE Three.js namespace.
     * @param {object} sceneDescription Scene description.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizePoint
     * @returns {any}
     */
    static #buildCoveredViaGroup(THREE, sceneDescription, normalizePoint) {
        const vias =
            PcbScene3dCopperDetailFilter.resolveCoveredStandaloneVias(
                sceneDescription
            )
        if (!vias.length) {
            return new THREE.Group()
        }

        return PcbScene3dViaFactory.buildGroup(
            THREE,
            vias,
            sceneDescription?.board?.thicknessMil,
            normalizePoint,
            {
                surfaceMaterial: PcbScene3dMaskCoveredCopperMaterial.build(
                    THREE,
                    PcbScene3dCopperDetailGroupBuilder.#coveredCopperMaterialOptions(
                        sceneDescription
                    )
                )
            }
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
     * @returns {any}
     */
    static #buildExposedGroup(
        THREE,
        sceneDescription,
        topZ,
        normalizePoint,
        drillCutouts,
        onProgress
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
                drillDetail: sceneDescription?.detail
            }
        )
    }

    /**
     * Builds exposed via and through-hole barrel detail.
     * @param {any} THREE Three.js namespace.
     * @param {object} sceneDescription Scene description.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizePoint
     * @returns {any}
     */
    static #buildViaGroup(THREE, sceneDescription, normalizePoint) {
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
            normalizePoint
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
     * @returns {{ coveredTrackColor?: number, coveredFillColor?: number, solderMaskColor: number }}
     */
    static #coveredCopperMaterialOptions(sceneDescription) {
        return {
            coveredTrackColor:
                sceneDescription?.board?.viewColors?.coveredTrackColor,
            coveredFillColor:
                sceneDescription?.board?.viewColors?.coveredFillColor,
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

    /**
     * Resolves opaque silkscreen fill polygons that should hide covered copper.
     * @param {{ top?: object, bottom?: object } | undefined} silkscreen Scene silkscreen detail.
     * @returns {{ top: { x: number, y: number }[][], bottom: { x: number, y: number }[][] }}
     */
    static #resolveSilkscreenFillOcclusions(silkscreen) {
        return {
            top: PcbScene3dCopperDetailGroupBuilder.#resolveSideFillOcclusions(
                silkscreen?.top
            ),
            bottom: PcbScene3dCopperDetailGroupBuilder.#resolveSideFillOcclusions(
                silkscreen?.bottom
            )
        }
    }

    /**
     * Resolves fill contours on one silkscreen side. Areas with holes hide
     * nothing, because the copper shows through their holes. Pieces of strokes
     * hide as little as whole strokes do.
     * @param {{ fills?: any[] } | undefined} side Side-specific silkscreen detail.
     * @returns {{ x: number, y: number }[][]}
     */
    static #resolveSideFillOcclusions(side) {
        return (Array.isArray(side?.fills) ? side.fills : [])
            .filter((fill) => !fill?.holes?.length && !fill?.isStroke)
            .map((fill) =>
                Array.isArray(fill?.points) && fill.points.length >= 3
                    ? fill.points
                    : PcbScene3dCopperDetailGroupBuilder.#resolveBoxFillPoints(
                          fill
                      )
            )
            .map((points) =>
                points
                    .map((point) => ({
                        x: Number(point?.x),
                        y: Number(point?.y)
                    }))
                    .filter(
                        (point) =>
                            Number.isFinite(point.x) && Number.isFinite(point.y)
                    )
            )
            .filter((points) => points.length >= 3)
            .filter((points) =>
                PcbScene3dCopperDetailGroupBuilder.#isBoundedSilkscreenOcclusion(
                    points
                )
            )
    }

    /**
     * Resolves a rectangular fill as a polygon contour.
     * @param {{ x1?: number, y1?: number, x2?: number, y2?: number } | undefined} fill Fill record.
     * @returns {{ x: number, y: number }[]}
     */
    static #resolveBoxFillPoints(fill) {
        const x1 = Number(fill?.x1)
        const y1 = Number(fill?.y1)
        const x2 = Number(fill?.x2)
        const y2 = Number(fill?.y2)

        if (
            !Number.isFinite(x1) ||
            !Number.isFinite(y1) ||
            !Number.isFinite(x2) ||
            !Number.isFinite(y2)
        ) {
            return []
        }

        return [
            { x: x1, y: y1 },
            { x: x2, y: y1 },
            { x: x2, y: y2 },
            { x: x1, y: y2 }
        ]
    }

    /**
     * Checks whether a silkscreen fill is small enough for copper clipping.
     * @param {{ x: number, y: number }[]} points Fill contour points.
     * @returns {boolean}
     */
    static #isBoundedSilkscreenOcclusion(points) {
        const bounds =
            PcbScene3dCopperDetailGroupBuilder.#resolveSilkscreenBounds(points)
        const span = Math.max(
            bounds.maxX - bounds.minX,
            bounds.maxY - bounds.minY
        )

        return (
            Number.isFinite(span) &&
            span <=
                PcbScene3dCopperDetailGroupBuilder
                    .#MAX_SILKSCREEN_OCCLUSION_SPAN_MIL
        )
    }

    /**
     * Resolves the bounds for one silkscreen fill contour.
     * @param {{ x: number, y: number }[]} points Fill contour points.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static #resolveSilkscreenBounds(points) {
        return points.reduce(
            (bounds, point) => ({
                minX: Math.min(bounds.minX, point.x),
                maxX: Math.max(bounds.maxX, point.x),
                minY: Math.min(bounds.minY, point.y),
                maxY: Math.max(bounds.maxY, point.y)
            }),
            { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
        )
    }

    /**
     * Resolves opaque geometry that should hide mask-covered copper.
     * @param {object | undefined} detail Scene detail.
     * @returns {{ top: { x: number, y: number }[][], bottom: { x: number, y: number }[][] }}
     */
    static #resolveCoveredCopperOcclusions(detail) {
        const silkscreenOcclusions =
            PcbScene3dCopperDetailGroupBuilder.#resolveSilkscreenFillOcclusions(
                detail?.silkscreen
            )

        return {
            top: silkscreenOcclusions.top.concat(
                PcbScene3dPadOcclusions.resolve(detail?.pads, 'top')
            ),
            bottom: silkscreenOcclusions.bottom.concat(
                PcbScene3dPadOcclusions.resolve(detail?.pads, 'bottom')
            )
        }
    }
}
