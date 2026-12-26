import { PcbScene3dStrokeBuilder } from './PcbScene3dStrokeBuilder.mjs'
import { PcbScene3dStrokeJoints } from './PcbScene3dStrokeJoints.mjs'
import { PcbScene3dWorkProgress } from './PcbScene3dWorkProgress.mjs'
import { PcbScene3dCopperPrismBuilder } from './PcbScene3dCopperPrismBuilder.mjs'
import { PcbScene3dPadFactory } from './PcbScene3dPadFactory.mjs'
import { PcbScene3dPrismCutter } from './PcbScene3dPrismCutter.mjs'
import { PcbScene3dCopperTextFactory } from './PcbScene3dCopperTextFactory.mjs'
import { PcbScene3dFlatNormals } from './PcbScene3dFlatNormals.mjs'
import { PcbScene3dMaskCoveredCopperMaterial } from './PcbScene3dMaskCoveredCopperMaterial.mjs'
import { PcbScene3dCopperOcclusionClipper } from './PcbScene3dCopperOcclusionClipper.mjs'
import { PcbScene3dCopperLayerFilter } from './PcbScene3dCopperLayerFilter.mjs'
import { PcbScene3dCopperFillMeshBuilder } from './PcbScene3dCopperFillMeshBuilder.mjs'
import { PcbScene3dMaskCoveredCopperSideGroupBuilder } from './PcbScene3dMaskCoveredCopperSideGroupBuilder.mjs'
import { PcbScene3dCopperDrillCutoutBuilder } from './PcbScene3dCopperDrillCutoutBuilder.mjs'
import { PcbScene3dCopperFillAreaClipper } from './PcbScene3dCopperFillAreaClipper.mjs'
import { PcbScene3dCopperFillCoverageContext } from './PcbScene3dCopperFillCoverageContext.mjs'
import { PcbScene3dCopperFillLoopSetResolver } from './PcbScene3dCopperFillLoopSetResolver.mjs'

/**
 * Builds copper-detail meshes for the interactive 3D PCB scene.
 */
export class PcbScene3dCopperFactory {
    static #COPPER_COLOR = 0xd9a61d

    /**
     * Returns half the visual copper extrusion thickness.
     * @returns {number}
     */
    static visualHalfThicknessMil() {
        return PcbScene3dCopperPrismBuilder.halfThicknessMil()
    }

    /**
     * Builds the combined top and bottom copper group.
     * @param {any} THREE
     * @param {{ tracks?: any[], arcs?: any[], fills?: any[], polygons?: any[], pads?: any[], vias?: any[], copperTexts?: any[] }} detail
     * @param {number} topZ
     * @param {number} bottomZ
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {{ coordinateSystem?: string, drillCutouts?: any[], drillDetail?: object }} [options]
     * @returns {any}
     */
    static buildGroup(
        THREE,
        detail,
        topZ,
        bottomZ,
        normalizeBoardPoint,
        options = {}
    ) {
        const group = new THREE.Group()
        const topGroup = PcbScene3dCopperFactory.#buildSideGroup(
            THREE,
            {
                tracks: PcbScene3dCopperLayerFilter.tracks(
                    detail?.tracks,
                    'top'
                ),
                arcs: PcbScene3dCopperLayerFilter.arcs(detail?.arcs, 'top'),
                fills: PcbScene3dCopperLayerFilter.fills(
                    [...(detail?.fills || []), ...(detail?.polygons || [])],
                    'top'
                ),
                pads: detail?.pads || [],
                vias: detail?.vias || [],
                copperTexts: detail?.copperTexts || []
            },
            Math.abs(Number(topZ || 0)),
            normalizeBoardPoint,
            false,
            options
        )
        const bottomGroup = PcbScene3dCopperFactory.#buildSideGroup(
            THREE,
            {
                tracks: PcbScene3dCopperLayerFilter.tracks(
                    detail?.tracks,
                    'bottom'
                ),
                arcs: PcbScene3dCopperLayerFilter.arcs(detail?.arcs, 'bottom'),
                fills: PcbScene3dCopperLayerFilter.fills(
                    [...(detail?.fills || []), ...(detail?.polygons || [])],
                    'bottom'
                ),
                pads: detail?.pads || [],
                vias: detail?.vias || [],
                copperTexts: detail?.copperTexts || []
            },
            Math.abs(Number(bottomZ || 0)),
            normalizeBoardPoint,
            true,
            options
        )

        if (topGroup.children.length) group.add(topGroup)
        if (bottomGroup.children.length) group.add(bottomGroup)

        return group
    }

    /**
     * Builds top and bottom copper detail that is covered by solder mask.
     * @param {any} THREE
     * @param {{ tracks?: any[], arcs?: any[], fills?: any[], polygons?: any[], copperTexts?: any[] }} detail Mask-covered detail.
     * @param {number} topZ
     * @param {number} bottomZ
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {{ coveredTrackColor?: number, coveredFillColor?: number, solderMaskColor?: number, occlusionCutouts?: object, drillCutouts?: any[], drillDetail?: object, unionCoveredLayerPrimitives?: boolean }} [options]
     * @returns {any}
     */
    static buildMaskCoveredGroup(
        THREE,
        detail,
        topZ,
        bottomZ,
        normalizeBoardPoint,
        options = {}
    ) {
        const group = new THREE.Group()
        const material = PcbScene3dMaskCoveredCopperMaterial.build(
            THREE,
            options
        )
        const drillCutouts = Array.isArray(options?.drillCutouts)
            ? options.drillCutouts
            : PcbScene3dCopperDrillCutoutBuilder.resolve(
                  options?.drillDetail || detail
              )
        const topCutouts = PcbScene3dCopperOcclusionClipper.normalizeCutouts(
            [...(options?.occlusionCutouts?.top || []), ...drillCutouts],
            normalizeBoardPoint,
            false
        )
        const bottomCutouts = PcbScene3dCopperOcclusionClipper.normalizeCutouts(
            [...(options?.occlusionCutouts?.bottom || []), ...drillCutouts],
            normalizeBoardPoint,
            true
        )
        const topGroup = PcbScene3dCopperFactory.#buildMaskCoveredSideGroup(
            THREE,
            {
                tracks: PcbScene3dCopperLayerFilter.tracks(
                    detail?.tracks,
                    'top'
                ),
                arcs: PcbScene3dCopperLayerFilter.arcs(detail?.arcs, 'top'),
                fills: PcbScene3dCopperLayerFilter.fills(
                    [...(detail?.fills || []), ...(detail?.polygons || [])],
                    'top'
                ),
                copperTexts: detail?.copperTexts || []
            },
            Math.abs(Number(topZ || 0)),
            normalizeBoardPoint,
            false,
            material,
            topCutouts,
            options
        )
        const bottomGroup = PcbScene3dCopperFactory.#buildMaskCoveredSideGroup(
            THREE,
            {
                tracks: PcbScene3dCopperLayerFilter.tracks(
                    detail?.tracks,
                    'bottom'
                ),
                arcs: PcbScene3dCopperLayerFilter.arcs(detail?.arcs, 'bottom'),
                fills: PcbScene3dCopperLayerFilter.fills(
                    [...(detail?.fills || []), ...(detail?.polygons || [])],
                    'bottom'
                ),
                copperTexts: detail?.copperTexts || []
            },
            Math.abs(Number(bottomZ || 0)),
            normalizeBoardPoint,
            true,
            material,
            bottomCutouts,
            options
        )

        if (topGroup.children.length) group.add(topGroup)
        if (bottomGroup.children.length) group.add(bottomGroup)

        return group
    }

    /**
     * Builds one side-specific copper group.
     * @param {any} THREE
     * @param {{ tracks?: any[], arcs?: any[], fills?: any[], pads?: any[], vias?: any[], copperTexts?: any[] }} detail
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @param {{ coordinateSystem?: string, drillCutouts?: any[], drillDetail?: object }} [options]
     * @returns {any}
     */
    static #buildSideGroup(
        THREE,
        detail,
        z,
        normalizeBoardPoint,
        mirrorY,
        options = {}
    ) {
        const group = new THREE.Group()
        const drillCutouts =
            PcbScene3dCopperDrillCutoutBuilder.resolveFromOptions(
                options,
                detail,
                normalizeBoardPoint,
                mirrorY
            )
        const { trackMesh, arcMesh } =
            PcbScene3dCopperFactory.#buildStrokeMeshes(
                THREE,
                detail,
                z,
                normalizeBoardPoint,
                mirrorY,
                { onProgress: options.onProgress }
            )
        const fillMesh = PcbScene3dCopperFillMeshBuilder.build(
            THREE,
            detail?.fills || [],
            z,
            PcbScene3dCopperPrismBuilder.thicknessMil(),
            normalizeBoardPoint,
            mirrorY,
            PcbScene3dCopperFactory.#buildMaterial(THREE),
            drillCutouts
        )
        const padGroup = PcbScene3dPadFactory.buildGroup(
            THREE,
            detail?.pads || [],
            z,
            normalizeBoardPoint,
            {
                side: mirrorY ? 'bottom' : 'top',
                onProgress: options.onProgress,
                mirrorY
            }
        )
        const textGroup = PcbScene3dCopperTextFactory.buildGroup(
            THREE,
            PcbScene3dCopperTextFactory.strokeTexts(detail?.copperTexts),
            z + 0.25,
            normalizeBoardPoint,
            {
                glyphYUp: PcbScene3dCopperFactory.#usesYUpGlyphs(options),
                side: mirrorY ? 'bottom' : 'top',
                mirrorY
            }
        )

        if (trackMesh) group.add(trackMesh)
        if (arcMesh) group.add(arcMesh)
        if (fillMesh) group.add(fillMesh)
        if (padGroup.children.length) group.add(padGroup)
        if (textGroup.children.length) group.add(textGroup)
        if (mirrorY && group.children.length) group.rotation.x = Math.PI

        return group
    }

    /**
     * Builds one side of the mask-covered copper relief.
     * @param {any} THREE
     * @param {{ tracks?: any[], arcs?: any[], fills?: any[], copperTexts?: any[] }} detail Mask-covered detail.
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @param {any} material Shared covered-trace material.
     * @param {{ x: number, y: number }[][]} occlusionCutouts Silkscreen ink polygons covering this copper.
     * @param {{ coveredTrackColor?: number, coveredFillColor?: number, solderMaskColor?: number, unionCoveredLayerPrimitives?: boolean }} [options] Build options.
     * @returns {any}
     */
    static #buildMaskCoveredSideGroup(
        THREE,
        detail,
        z,
        normalizeBoardPoint,
        mirrorY,
        material,
        occlusionCutouts,
        options = {}
    ) {
        const measure = PcbScene3dWorkProgress.forDetail(detail, options)
        const fills = measure('fills')
        const shouldUnionCoveredLayerPrimitives =
            PcbScene3dCopperFactory.#shouldUnionCoveredLayerPrimitives(options)
        // Strokes are cut by all fills. Without that the fills are resolved
        // one after another when their mesh is built, which needs less memory.
        const loopSets = shouldUnionCoveredLayerPrimitives
            ? PcbScene3dCopperFillLoopSetResolver.resolve(
                  fills,
                  normalizeBoardPoint,
                  mirrorY
              )
            : null
        const cutter = new PcbScene3dPrismCutter(occlusionCutouts)
        let coverageContext = null
        // The side that faces the board never shows through the solder mask.
        let { trackMesh, arcMesh } = PcbScene3dCopperFactory.#buildStrokeMeshes(
            THREE,
            detail,
            z,
            normalizeBoardPoint,
            mirrorY,
            {
                material,
                cutter,
                hasLowerSide: false,
                onProgress: options.onProgress
            }
        )
        if (loopSets?.length && (trackMesh || arcMesh)) {
            coverageContext =
                PcbScene3dCopperFillCoverageContext.fromLoopSets(loopSets)
            if (trackMesh) {
                trackMesh = PcbScene3dCopperFillAreaClipper.filterPrepared(
                    THREE,
                    trackMesh,
                    coverageContext,
                    { subdividePartialTriangles: false }
                )
            }
            if (arcMesh) {
                arcMesh = PcbScene3dCopperFillAreaClipper.filterPrepared(
                    THREE,
                    arcMesh,
                    coverageContext,
                    { subdividePartialTriangles: false }
                )
            }
        }
        const fillMesh = PcbScene3dCopperFillMeshBuilder.build(
            THREE,
            fills,
            z,
            PcbScene3dCopperPrismBuilder.thicknessMil(),
            normalizeBoardPoint,
            mirrorY,
            material,
            occlusionCutouts,
            {
                surfaceOnly: true,
                clipContainedFillOverlaps: shouldUnionCoveredLayerPrimitives,
                loopSets,
                coverageContext,
                cutter
            }
        )
        const textGroup = PcbScene3dCopperTextFactory.buildGroup(
            THREE,
            PcbScene3dCopperTextFactory.strokeTexts(detail?.copperTexts),
            z,
            normalizeBoardPoint,
            {
                glyphYUp: PcbScene3dCopperFactory.#usesYUpGlyphs(options),
                side: mirrorY ? 'bottom' : 'top',
                mirrorY,
                ...PcbScene3dMaskCoveredCopperMaterial.textOptions(
                    options?.solderMaskColor
                ),
                drillCutouts: occlusionCutouts,
                cutter
            }
        )
        const textMesh = textGroup.children[0] || null
        return PcbScene3dMaskCoveredCopperSideGroupBuilder.build(THREE, {
            trackMesh,
            arcMesh,
            fillMesh,
            textMesh,
            coveredTrackColor: options.coveredTrackColor,
            coveredFillColor: options.coveredFillColor,
            z,
            mirrorY
        })
    }

    /**
     * Checks whether copper text glyph strokes are already in y-up scene space.
     * @param {{ coordinateSystem?: string } | undefined} options
     * @returns {boolean}
     */
    static #usesYUpGlyphs(options) {
        return String(options?.coordinateSystem || '') === 'kicad-3d-y-up'
    }

    /**
     * Checks whether covered primitives should render as one layer union.
     * @param {{ unionCoveredLayerPrimitives?: boolean } | undefined} options Build options.
     * @returns {boolean}
     */
    static #shouldUnionCoveredLayerPrimitives(options) {
        return options?.unionCoveredLayerPrimitives === true
    }

    /**
     * Builds the widened copper tracks and arcs of one face.
     * @param {any} THREE
     * @param {{ tracks?: any[], arcs?: any[] }} detail Tracks and arcs.
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @param {{ material?: any, cutter?: PcbScene3dPrismCutter, hasLowerSide?: boolean, onProgress?: Function }} [options] Material override, cutter of the openings, whether the side that faces the board is needed, and a progress observer.
     * @returns {{ trackMesh: any | null, arcMesh: any | null }}
     */
    static #buildStrokeMeshes(
        THREE,
        detail,
        z,
        normalizeBoardPoint,
        mirrorY,
        options = {}
    ) {
        const halfThickness = PcbScene3dCopperPrismBuilder.halfThicknessMil()
        const builderOptions = {
            topZ: z + halfThickness,
            bottomZ: z - halfThickness,
            hasLowerSide: options.hasLowerSide,
            joints: new PcbScene3dStrokeJoints(),
            cutter: options.cutter
        }
        const trackStrokes = new PcbScene3dStrokeBuilder(builderOptions)
        const arcStrokes = new PcbScene3dStrokeBuilder(builderOptions)
        const resolvePoint = (x, y) =>
            PcbScene3dCopperFactory.#normalizePoint(
                normalizeBoardPoint,
                Number(x || 0),
                Number(y || 0),
                mirrorY
            )
        for (const track of detail?.tracks || []) {
            trackStrokes.addTrack(
                resolvePoint(track?.x1, track?.y1),
                resolvePoint(track?.x2, track?.y2),
                track?.width,
                track
            )
        }
        for (const arc of detail?.arcs || []) {
            arcStrokes.addArc(resolvePoint(arc?.x, arc?.y), arc, mirrorY)
        }

        return {
            trackMesh: PcbScene3dCopperFactory.#buildStrokeMesh(
                THREE,
                trackStrokes,
                'tracks',
                options
            ),
            arcMesh: PcbScene3dCopperFactory.#buildStrokeMesh(
                THREE,
                arcStrokes,
                'arcs',
                options
            )
        }
    }

    /**
     * Builds one copper stroke mesh.
     * @param {any} THREE
     * @param {PcbScene3dStrokeBuilder} strokes Strokes of one face.
     * @param {string} stage Name of the strokes for the progress.
     * @param {{ material?: any, onProgress?: Function }} options Material override and progress observer.
     * @returns {any | null}
     */
    static #buildStrokeMesh(THREE, strokes, stage, { material, onProgress }) {
        const positions = strokes.buildCut((rows) =>
            PcbScene3dWorkProgress.items(rows, stage, onProgress)
        )
        if (!positions.length) {
            return null
        }

        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(positions, 3)
        )
        // Covered copper gets its normals after it was pressed into the mask.
        if (!material) PcbScene3dFlatNormals.compute(THREE, geometry)

        return new THREE.Mesh(
            geometry,
            material || PcbScene3dCopperFactory.#buildMaterial(THREE)
        )
    }

    /**
     * Builds the shared copper material.
     * @param {any} THREE
     * @returns {any}
     */
    static #buildMaterial(THREE) {
        return new THREE.MeshStandardMaterial({
            color: PcbScene3dCopperFactory.#COPPER_COLOR,
            roughness: 0.38,
            metalness: 0.55,
            side: THREE.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2
        })
    }

    /**
     * Normalizes one board point and optionally mirrors it around the local
     * X axis so underside copper keeps its world position after the face flip
     * rotates it below the board.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {number} x
     * @param {number} y
     * @param {boolean} mirrorY
     * @returns {{ x: number, y: number }}
     */
    static #normalizePoint(normalizeBoardPoint, x, y, mirrorY) {
        const point = normalizeBoardPoint(x, y)

        return {
            x: point.x,
            y: mirrorY ? -point.y : point.y
        }
    }
}
