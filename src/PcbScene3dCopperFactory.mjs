import { PcbAssemblyDrilledStrokeOutline } from './PcbAssemblyDrilledStrokeOutline.mjs'
import { PcbScene3dBoardMaskOpenings } from './PcbScene3dBoardMaskOpenings.mjs'
import { PcbScene3dBoardMaterialPalette } from './PcbScene3dBoardMaterialPalette.mjs'
import { PcbScene3dTriangleBuffer } from './PcbScene3dTriangleBuffer.mjs'
import { PcbScene3dPadOcclusions } from './PcbScene3dPadOcclusions.mjs'
import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'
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
     * @param {{ coordinateSystem?: string, drillCutouts?: any[], drillDetail?: object, padFaces?: Map }} [options]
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
     * @param {import('./PcbScene3dBoardMaterialPalette.mjs').BoardColors & { solderMaskColor?: number, occlusionCutouts?: object, occlusionCutoutsMatchMeshes?: boolean, drillCutouts?: any[], drillDetail?: object, unionCoveredLayerPrimitives?: boolean }} [options]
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
        const lands = options?.drillDetail || detail
        const openings =
            options?.occlusionCutouts ?? PcbScene3dPadOcclusions.openings(lands)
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
                copperTexts: detail?.copperTexts || [],
                pads: lands?.pads,
                vias: lands?.vias,
                maskOpenings: lands?.maskOpenings
            },
            Math.abs(Number(topZ || 0)),
            normalizeBoardPoint,
            false,
            material,
            openings.top,
            drillCutouts,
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
                copperTexts: detail?.copperTexts || [],
                pads: lands?.pads,
                vias: lands?.vias,
                maskOpenings: lands?.maskOpenings
            },
            Math.abs(Number(bottomZ || 0)),
            normalizeBoardPoint,
            true,
            material,
            openings.bottom,
            drillCutouts,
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
     * @param {{ coordinateSystem?: string, drillCutouts?: any[], drillDetail?: object, padFaces?: Map }} [options]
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
        const { strokes, areas } =
            PcbScene3dCopperFactory.#separateDrilledStrokes(detail)
        const { trackMesh, arcMesh } =
            PcbScene3dCopperFactory.#buildStrokeMeshes(
                THREE,
                strokes,
                z,
                normalizeBoardPoint,
                mirrorY,
                { onProgress: options.onProgress }
            )
        const areaMaterial = PcbScene3dMaterialFinish.buildExposedCopper(THREE)
        const buildAreas = (sources, cutouts) =>
            PcbScene3dCopperFillMeshBuilder.build(
                THREE,
                sources,
                z,
                PcbScene3dCopperPrismBuilder.thicknessMil(),
                normalizeBoardPoint,
                mirrorY,
                areaMaterial,
                cutouts
            )
        const fillMesh = buildAreas(detail?.fills || [], drillCutouts)
        // These have their holes already, so that no drill is left to cut.
        const drilledStrokeMesh = buildAreas(areas, [])
        if (drilledStrokeMesh) drilledStrokeMesh.name = 'copper-drilled-strokes'
        const padGroup = PcbScene3dPadFactory.buildGroup(
            THREE,
            detail?.pads || [],
            z,
            normalizeBoardPoint,
            {
                side: mirrorY ? 'bottom' : 'top',
                onProgress: options.onProgress,
                padFaces: options.padFaces,
                mirrorY
            }
        )
        const textGroup = PcbScene3dCopperTextFactory.buildGroup(
            THREE,
            PcbScene3dCopperTextFactory.strokeTexts(detail?.copperTexts),
            z + PcbScene3dCopperPrismBuilder.halfThicknessMil(),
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
        if (drilledStrokeMesh) group.add(drilledStrokeMesh)
        if (padGroup.children.length) group.add(padGroup)
        if (textGroup.children.length) group.add(textGroup)
        if (mirrorY && group.children.length) group.rotation.x = Math.PI

        return group
    }

    /**
     * Turns bare strokes that name holes into areas with these holes. Their
     * holes have a wall then. Covered strokes lose all holes when their mesh is
     * cut, and the solder mask hides the walls.
     * @param {{ tracks?: any[], arcs?: any[] }} detail Copper of one side.
     * @returns {{ strokes: { tracks: any[], arcs: any[] }, areas: { points: number[][], holes: number[][][] }[] }}
     */
    static #separateDrilledStrokes(detail) {
        const outline = PcbAssemblyDrilledStrokeOutline
        const isWhole = (stroke) => !outline.hasHoles(stroke)
        const tracks = detail?.tracks || []
        const arcs = detail?.arcs || []
        const loops = [
            ...tracks.filter(outline.hasHoles).flatMap(outline.track),
            ...arcs.filter(outline.hasHoles).flatMap(outline.arc)
        ]

        return {
            strokes: {
                tracks: tracks.filter(isWhole),
                arcs: arcs.filter(isWhole)
            },
            areas: loops.map(({ outer, holes }) => ({ points: outer, holes }))
        }
    }

    /**
     * Builds one side of the mask-covered copper relief.
     * @param {any} THREE
     * @param {{ tracks?: any[], arcs?: any[], fills?: any[], copperTexts?: any[] }} detail Mask-covered detail.
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @param {any} material Shared covered-trace material.
     * @param {{ x: number, y: number }[][]} landCutouts Pad and via faces.
     * @param {{ x: number, y: number }[][]} drillCutouts Drills and board cutouts.
     * @param {import('./PcbScene3dBoardMaterialPalette.mjs').BoardColors & { unionCoveredLayerPrimitives?: boolean }} [options] Build options.
     * @returns {any}
     */
    static #buildMaskCoveredSideGroup(
        THREE,
        detail,
        z,
        normalizeBoardPoint,
        mirrorY,
        material,
        landCutouts,
        drillCutouts,
        options = {}
    ) {
        const measure = PcbScene3dWorkProgress.forDetail(detail, options)
        // A pad with no opening is still a copper island under the mask.
        // Passing it through the pour builder preserves exact drill cutouts.
        const contours = PcbScene3dPadOcclusions.resolve(
            detail.pads,
            mirrorY ? 'bottom' : 'top',
            true
        )
        const fills = contours.length
            ? [...measure('fills'), ...contours.map((points) => ({ points }))]
            : measure('fills')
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
        // Keep mesh boundaries exactly aligned. Drills and separately
        // supplied circular apertures retain their tangent approximation.
        const lands = PcbScene3dCopperOcclusionClipper.normalizeCutouts(
            landCutouts,
            normalizeBoardPoint,
            mirrorY
        )
        const occlusionCutouts = lands.concat(
            PcbScene3dCopperOcclusionClipper.normalizeCutouts(
                drillCutouts,
                normalizeBoardPoint,
                mirrorY
            )
        )
        const cutter = new PcbScene3dPrismCutter(occlusionCutouts, {
            exactContourCount:
                !options.occlusionCutouts || options.occlusionCutoutsMatchMeshes
                    ? lands.length
                    : 0
        })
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
        // Editable routes need their own surface even inside a pour. Still
        // resolve overlaps between the pours themselves below.
        if (
            loopSets?.length &&
            (trackMesh || arcMesh) &&
            options.separateCoveredCopper !== true
        ) {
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
                keepSideWalls: true,
                // The mask relief gets its final normals after cutting and compression.
                deferNormals: true,
                clipContainedFillOverlaps: shouldUnionCoveredLayerPrimitives,
                loopSets,
                coverageContext,
                cutter
            }
        )
        const textGroup = PcbScene3dCopperTextFactory.buildGroup(
            THREE,
            PcbScene3dCopperTextFactory.strokeTexts(detail?.copperTexts),
            z + PcbScene3dCopperPrismBuilder.halfThicknessMil(),
            normalizeBoardPoint,
            {
                glyphYUp: PcbScene3dCopperFactory.#usesYUpGlyphs(options),
                side: mirrorY ? 'bottom' : 'top',
                mirrorY,
                material,
                drillCutouts: occlusionCutouts,
                cutter
            }
        )
        const meshes = {
            trackMesh,
            arcMesh,
            fillMesh,
            textMesh: textGroup.children[0] || null
        }
        const rims = {}
        const exposedMesh = this.#separateOpenCopper(
            THREE,
            meshes,
            rims,
            detail,
            normalizeBoardPoint,
            mirrorY
        )
        const colors = PcbScene3dBoardMaterialPalette.coveredCopper(
            options,
            mirrorY
        )
        return PcbScene3dMaskCoveredCopperSideGroupBuilder.build(THREE, {
            ...meshes,
            exposedMesh,
            coveredTrackColor: colors.tracks,
            coveredFillColor: colors.fills,
            separateCoveredCopper: options.separateCoveredCopper === true,
            rims,
            z,
            mirrorY
        })
    }

    /**
     * Split only the copper left after removing pad faces, holes and cutouts.
     * The parts inside the film openings keep their original copper height.
     * The remainder will receive the higher mask surface and its tint.
     * @param {any} THREE Three.js namespace.
     * @param {object} meshes Prepared, non-indexed meshes of one face.
     * @param {object} rims Boundary segments to join the two surface levels.
     * @param {object} detail Board features, including pad and via clearances.
     * @param {Function} normalizeBoardPoint Board normalizer.
     * @param {boolean} mirrorY Whether this face will be turned over.
     * @returns {any | null} All the newly exposed copper of this face in one mesh.
     */
    static #separateOpenCopper(
        THREE,
        meshes,
        rims,
        detail,
        normalizeBoardPoint,
        mirrorY
    ) {
        if (!Object.values(meshes).some(Boolean)) return null
        const openings = PcbScene3dBoardMaskOpenings.resolve(
            detail,
            mirrorY ? 'bottom' : 'top',
            (x, y) => this.#normalizePoint(normalizeBoardPoint, x, y, mirrorY)
        )
        if (!openings.length) return null

        const cutter = new PcbScene3dPrismCutter(
            openings.map(({ points }) => points),
            { exactContourCount: openings.length }
        )
        const exposed = new PcbScene3dTriangleBuffer()
        for (const [key, mesh] of Object.entries(meshes)) {
            if (!mesh) continue
            const geometry = mesh.geometry
            const edges = []
            const remaining = cutter.cut(
                geometry.attributes.position.array,
                exposed,
                (ax, ay, bx, by) => edges.push(ax, ay, bx, by)
            )
            if (!remaining) continue
            if (!remaining.length) {
                meshes[key] = null
                continue
            }
            if (edges.length) rims[key] = edges
            geometry.setAttribute(
                'position',
                new THREE.Float32BufferAttribute(remaining, 3)
            )
        }
        if (!exposed.length) return null
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(exposed.values, 3)
        )
        PcbScene3dFlatNormals.compute(THREE, geometry)
        const exposedMesh = new THREE.Mesh(
            geometry,
            PcbScene3dMaterialFinish.buildExposedCopper(THREE)
        )
        exposedMesh.name = 'exposed-copper-in-mask-openings'
        return exposedMesh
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
            material || PcbScene3dMaterialFinish.buildExposedCopper(THREE)
        )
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
