import { PcbScene3dInkFill } from './PcbScene3dInkFill.mjs'
import { PcbScene3dCopperTextFactory } from './PcbScene3dCopperTextFactory.mjs'
import { PcbScene3dDrillCutoutFilter } from './PcbScene3dDrillCutoutFilter.mjs'
import { PcbScene3dFlatNormals } from './PcbScene3dFlatNormals.mjs'
import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'
import { PcbScene3dPolygonOverlap } from './PcbScene3dPolygonOverlap.mjs'
import { PcbScene3dShapeGeometryFactory } from './PcbScene3dShapeGeometryFactory.mjs'
import { PcbScene3dShapeHoleMerger } from './PcbScene3dShapeHoleMerger.mjs'
import { PcbScene3dShapePathFactory } from './PcbScene3dShapePathFactory.mjs'
import { PcbScene3dShapeHoleGeometryCleaner } from './PcbScene3dShapeHoleGeometryCleaner.mjs'
import { PcbScene3dSilkscreenCutoutContext } from './PcbScene3dSilkscreenCutoutContext.mjs'
import { PcbScene3dSilkscreenFillSeamBuilder } from './PcbScene3dSilkscreenFillSeamBuilder.mjs'
import { PcbScene3dSilkscreenStrokeWidthResolver } from './PcbScene3dSilkscreenStrokeWidthResolver.mjs'
import { PcbScene3dStrokeBuilder } from './PcbScene3dStrokeBuilder.mjs'
import { PcbScene3dTrueTypeTextFactory } from './PcbScene3dTrueTypeTextFactory.mjs'

/**
 * Builds documentation-layer silkscreen meshes for the 3D PCB view.
 */
export class PcbScene3dSilkscreenFactory {
    static #DEFAULT_SILKSCREEN_COLOR = 0xf8f6ef
    static #FILL_THICKNESS_MIL = 0.8
    static #MIN_STROKE_WIDTH_MIL = 0.04
    static #TRACKS_PER_MESH = 1000
    static #STROKE_Z_OFFSET = 0.04

    /**
     * Builds the combined top and bottom silkscreen group.
     * @param {any} THREE
     * @param {{ top?: { fills?: any[], tracks?: any[], arcs?: any[], texts?: any[], drillCutouts?: { x: number, y: number }[][], copperCutouts?: { x: number, y: number }[][], fillColor?: number, strokeColor?: number, knockoutColor?: number, nativeTextKnockouts?: boolean }, bottom?: { fills?: any[], tracks?: any[], arcs?: any[], texts?: any[], drillCutouts?: { x: number, y: number }[][], copperCutouts?: { x: number, y: number }[][], fillColor?: number, strokeColor?: number, knockoutColor?: number, nativeTextKnockouts?: boolean } }} silkscreen
     * @param {number} topZ
     * @param {number} bottomZ
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {{ top?: PcbScene3dSilkscreenCutoutContext, bottom?: PcbScene3dSilkscreenCutoutContext }} [cutoutContexts] Internal build-scoped side preparations.
     * @param {typeof import('./PcbScene3dInkProfile.mjs').PcbScene3dInkProfile} [profile] Raised ink for printed artwork.
     * @returns {any}
     */
    static buildGroup(
        THREE,
        silkscreen,
        topZ,
        bottomZ,
        normalizeBoardPoint,
        cutoutContexts = {},
        profile
    ) {
        const group = new THREE.Group()
        const topGroup = PcbScene3dSilkscreenFactory.#buildSideGroup(
            THREE,
            silkscreen?.top,
            Math.abs(Number(topZ || 0)),
            normalizeBoardPoint,
            false,
            cutoutContexts.top,
            profile
        )
        const bottomGroup = PcbScene3dSilkscreenFactory.#buildSideGroup(
            THREE,
            silkscreen?.bottom,
            Math.abs(Number(bottomZ || 0)),
            normalizeBoardPoint,
            true,
            cutoutContexts.bottom,
            profile
        )

        if (topGroup.children.length) {
            group.add(topGroup)
        }
        if (bottomGroup.children.length) {
            group.add(bottomGroup)
        }

        return group
    }

    /**
     * Normalizes detached cutouts once for all batches on one board side.
     * The returned context must not be reused across separate scene builds.
     * @param {{ drillCutouts?: object[][], copperCutouts?: object[][] } | undefined} silkscreen Side artwork.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint Board normalizer.
     * @param {boolean} mirrorY Whether the side is mirrored.
     * @returns {PcbScene3dSilkscreenCutoutContext}
     */
    static prepareCutoutContext(silkscreen, normalizeBoardPoint, mirrorY) {
        const drillCutouts = PcbScene3dSilkscreenFactory.#normalizeCutouts(
            silkscreen?.drillCutouts,
            normalizeBoardPoint,
            mirrorY
        )
        const copperCutouts = PcbScene3dSilkscreenFactory.#normalizeCutouts(
            silkscreen?.copperCutouts,
            normalizeBoardPoint,
            mirrorY
        )
        return new PcbScene3dSilkscreenCutoutContext(
            drillCutouts.concat(copperCutouts)
        )
    }

    /**
     * Builds one side-specific silkscreen group.
     * @param {any} THREE
     * @param {{ fills?: any[], tracks?: any[], arcs?: any[], texts?: any[], drillCutouts?: { x: number, y: number }[][], copperCutouts?: { x: number, y: number }[][], fillColor?: number, strokeColor?: number, knockoutColor?: number, nativeTextKnockouts?: boolean } | undefined} silkscreen
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @param {PcbScene3dSilkscreenCutoutContext} [preparedCutoutContext] Shared side preparation.
     * @param {typeof import('./PcbScene3dInkProfile.mjs').PcbScene3dInkProfile} [profile] Raised ink for printed artwork.
     * @returns {any}
     */
    static #buildSideGroup(
        THREE,
        silkscreen,
        z,
        normalizeBoardPoint,
        mirrorY,
        preparedCutoutContext,
        profile
    ) {
        const group = new THREE.Group()
        const strokeColor = PcbScene3dSilkscreenFactory.#resolveMaterialColor(
            silkscreen?.strokeColor
        )
        const fillColor = PcbScene3dSilkscreenFactory.#resolveMaterialColor(
            silkscreen?.fillColor
        )
        const textMaterialColor = strokeColor
        const strokeZ = z + PcbScene3dSilkscreenFactory.#STROKE_Z_OFFSET
        const cutoutContext =
            preparedCutoutContext ||
            PcbScene3dSilkscreenFactory.prepareCutoutContext(
                silkscreen,
                normalizeBoardPoint,
                mirrorY
            )
        const surfaceCutouts = cutoutContext.surfaceCutouts
        const strokeMaterial = PcbScene3dSilkscreenFactory.#buildMaterial(
            THREE,
            strokeColor,
            profile
        )
        const fillMaterial = PcbScene3dSilkscreenFactory.#buildMaterial(
            THREE,
            fillColor,
            profile
        )
        const trackMeshes = PcbScene3dSilkscreenFactory.#buildTrackMeshes(
            THREE,
            silkscreen?.tracks || [],
            strokeZ,
            normalizeBoardPoint,
            mirrorY,
            strokeMaterial,
            cutoutContext,
            profile
        )
        const arcMesh = PcbScene3dSilkscreenFactory.#buildArcMesh(
            THREE,
            silkscreen?.arcs || [],
            strokeZ,
            normalizeBoardPoint,
            mirrorY,
            strokeMaterial,
            cutoutContext,
            profile
        )
        const fillMeshes = PcbScene3dSilkscreenFactory.#buildFillMeshes(
            THREE,
            silkscreen?.fills || [],
            z,
            normalizeBoardPoint,
            mirrorY,
            fillMaterial,
            surfaceCutouts,
            cutoutContext,
            profile
        )
        if (profile)
            for (const mesh of fillMeshes) PcbScene3dInkFill.apply(THREE, mesh)
        const fillSeamMeshes = PcbScene3dSilkscreenFillSeamBuilder.buildMeshes(
            THREE,
            silkscreen?.fills || [],
            z,
            normalizeBoardPoint,
            mirrorY,
            fillMaterial,
            surfaceCutouts,
            { cutter: cutoutContext.cutter }
        )
        const texts = Array.isArray(silkscreen?.texts) ? silkscreen.texts : []
        const renderableTexts = texts.filter(
            (text) =>
                !PcbScene3dSilkscreenFactory.#shouldSkipSourceText(
                    text,
                    silkscreen
                )
        )
        const textGroup = PcbScene3dCopperTextFactory.buildGroup(
            THREE,
            renderableTexts.filter(
                (text) => !PcbScene3dTrueTypeTextFactory.isTrueTypeText(text)
            ),
            strokeZ,
            normalizeBoardPoint,
            {
                drillCutouts: surfaceCutouts,
                filterSide: false,
                materialColor: strokeColor,
                profile,
                materialProperties: profile
                    ? PcbScene3dMaterialFinish.printedInkProperties()
                    : {
                          materialKind: 'basic',
                          ...PcbScene3dMaterialFinish.glossySilkscreenProperties(),
                          transparent: false,
                          opacity: 1,
                          toneMapped: false,
                          fog: false
                      },
                mirrorY,
                cutter: cutoutContext.cutter,
                side: mirrorY ? 'bottom' : 'top'
            }
        )
        const trueTypeTextGroup = PcbScene3dTrueTypeTextFactory.buildGroup(
            THREE,
            renderableTexts,
            strokeZ + (profile ? 0.56 : 0),
            normalizeBoardPoint,
            {
                materialColor: textMaterialColor,
                materialProperties: profile
                    ? PcbScene3dMaterialFinish.printedInkProperties()
                    : undefined,
                mirrorY
            }
        )

        if (trackMeshes.length) {
            group.add(...trackMeshes)
        }
        if (arcMesh) {
            group.add(arcMesh)
        }
        if (fillMeshes.length) {
            group.add(...fillMeshes)
        }
        if (fillSeamMeshes.length) {
            group.add(...fillSeamMeshes)
        }
        if (textGroup.children.length) {
            group.add(textGroup)
        }
        if (trueTypeTextGroup.children.length) {
            group.add(trueTypeTextGroup)
        }
        if (mirrorY && group.children.length) {
            group.rotation.x = Math.PI
        }

        return group
    }

    /**
     * Skips source text when recovered Altium fills already contain
     * the corresponding inverted-text holes.
     * @param {object} text
     * @param {{ nativeTextKnockouts?: boolean } | undefined} silkscreen
     * @returns {boolean}
     */
    static #shouldSkipSourceText(text, silkscreen) {
        return (
            Boolean(silkscreen?.nativeTextKnockouts) &&
            Boolean(text?.isInverted)
        )
    }

    /**
     * Builds filled meshes for stroke-style silkscreen tracks.
     * @param {any} THREE
     * @param {{ x1: number, y1: number, x2: number, y2: number, width?: number }[]} tracks
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @param {any} material
     * @param {PcbScene3dSilkscreenCutoutContext} cutoutContext
     * @param {typeof import('./PcbScene3dInkProfile.mjs').PcbScene3dInkProfile} [profile] Raised ink for printed artwork.
     * @returns {any[]}
     */
    static #buildTrackMeshes(
        THREE,
        tracks,
        z,
        normalizeBoardPoint,
        mirrorY,
        material,
        cutoutContext,
        profile
    ) {
        const meshes = []
        const denseHairline =
            PcbScene3dSilkscreenStrokeWidthResolver.resolveDenseHairline(tracks)

        for (
            let index = 0;
            index < tracks.length;
            index += PcbScene3dSilkscreenFactory.#TRACKS_PER_MESH
        ) {
            const strokes = PcbScene3dSilkscreenFactory.#createStrokes(
                z,
                profile
            )
            for (const track of tracks.slice(
                index,
                index + PcbScene3dSilkscreenFactory.#TRACKS_PER_MESH
            )) {
                strokes.addTrack(
                    PcbScene3dSilkscreenFactory.#normalizePoint(
                        normalizeBoardPoint,
                        Number(track.x1 || 0),
                        Number(track.y1 || 0),
                        mirrorY
                    ),
                    PcbScene3dSilkscreenFactory.#normalizePoint(
                        normalizeBoardPoint,
                        Number(track.x2 || 0),
                        Number(track.y2 || 0),
                        mirrorY
                    ),
                    PcbScene3dSilkscreenStrokeWidthResolver.resolveTrackWidth(
                        Number(track.width || 0),
                        denseHairline
                    )
                )
            }

            const mesh = PcbScene3dSilkscreenFactory.#buildStrokeMesh(
                THREE,
                strokes,
                material,
                cutoutContext,
                profile
            )
            if (mesh) {
                meshes.push(mesh)
            }
        }

        return meshes
    }

    /**
     * Builds one filled mesh for all stroke-style silkscreen arcs.
     * @param {any} THREE
     * @param {{ x: number, y: number, radius: number, startAngle: number, endAngle: number, width?: number }[]} arcs
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @param {any} material
     * @param {PcbScene3dSilkscreenCutoutContext} cutoutContext
     * @param {typeof import('./PcbScene3dInkProfile.mjs').PcbScene3dInkProfile} [profile] Raised ink for printed artwork.
     * @returns {any | null}
     */
    static #buildArcMesh(
        THREE,
        arcs,
        z,
        normalizeBoardPoint,
        mirrorY,
        material,
        cutoutContext,
        profile
    ) {
        const strokes = PcbScene3dSilkscreenFactory.#createStrokes(z, profile)

        for (const arc of arcs) {
            strokes.addArc(
                PcbScene3dSilkscreenFactory.#normalizePoint(
                    normalizeBoardPoint,
                    Number(arc.x || 0),
                    Number(arc.y || 0),
                    mirrorY
                ),
                arc,
                mirrorY
            )
        }

        return PcbScene3dSilkscreenFactory.#buildStrokeMesh(
            THREE,
            strokes,
            material,
            cutoutContext,
            profile
        )
    }

    /**
     * Creates a builder for strokes that may be as thin as a hairline.
     * @param {number} z
     * @param {typeof import('./PcbScene3dInkProfile.mjs').PcbScene3dInkProfile} [profile] Raised ink for printed artwork.
     * @returns {PcbScene3dStrokeBuilder}
     */
    static #createStrokes(z, profile) {
        return new PcbScene3dStrokeBuilder({
            topZ: z,
            profile,
            minWidth: PcbScene3dSilkscreenFactory.#MIN_STROKE_WIDTH_MIL
        })
    }

    /**
     * Builds thin fill meshes for silkscreen solids.
     * @param {any} THREE
     * @param {{ x1?: number, y1?: number, x2?: number, y2?: number, points?: { x: number, y: number }[], holes?: { x: number, y: number }[][] }[]} fills
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @param {any} material
     * @param {{ x: number, y: number }[][]} drillCutouts
     * @param {PcbScene3dSilkscreenCutoutContext} cutoutContext
     * @param {typeof import('./PcbScene3dInkProfile.mjs').PcbScene3dInkProfile} [profile] Raised ink for printed artwork.
     * @returns {any[]}
     */
    static #buildFillMeshes(
        THREE,
        fills,
        z,
        normalizeBoardPoint,
        mirrorY,
        material,
        drillCutouts,
        cutoutContext,
        profile
    ) {
        return fills.map((fill) => {
            const points = PcbScene3dSilkscreenFactory.#normalizeFillPoints(
                fill,
                normalizeBoardPoint,
                mirrorY,
                Boolean(profile || drillCutouts.length)
            )
            const fillHoles = PcbScene3dSilkscreenFactory.#normalizeFillHoles(
                fill,
                normalizeBoardPoint,
                mirrorY
            )

            if (
                points.length >= 3 &&
                THREE.Shape &&
                THREE.Path &&
                THREE.ShapeGeometry
            ) {
                return PcbScene3dSilkscreenFactory.#buildShapeFillMesh(
                    THREE,
                    points,
                    fillHoles,
                    z,
                    material,
                    cutoutContext
                )
            }

            return PcbScene3dSilkscreenFactory.#buildBoxFillMesh(
                THREE,
                fill,
                z,
                normalizeBoardPoint,
                mirrorY,
                material
            )
        })
    }

    /**
     * Builds one polygon fill mesh from authored silkscreen points.
     * @param {any} THREE
     * @param {{ x: number, y: number }[]} points Normalized polygon points.
     * @param {{ x: number, y: number }[][]} fillHoles Normalized authored polygon holes.
     * @param {number} z
     * @param {any} material
     * @param {PcbScene3dSilkscreenCutoutContext} cutoutContext
     * @returns {any}
     */
    static #buildShapeFillMesh(
        THREE,
        points,
        fillHoles,
        z,
        material,
        cutoutContext
    ) {
        const { authoredHoles, drillHoles, uncoveredCutouts } =
            PcbScene3dDrillCutoutFilter.partitionFillHoles(
                cutoutContext.cutoutsNear([points, ...fillHoles]),
                fillHoles,
                { preparedPolygonCache: cutoutContext.preparedPolygonCache }
            )
        const shape = PcbScene3dShapePathFactory.buildShape(THREE, points)
        const cutouts = PcbScene3dSilkscreenFactory.#partitionDrillCutouts(
            drillHoles.concat(uncoveredCutouts),
            points,
            cutoutContext
        )
        const authored = PcbScene3dSilkscreenFactory.#partitionDrillCutouts(
            authoredHoles,
            points,
            cutoutContext
        )
        const physicalShapeCutoutHoles =
            PcbScene3dShapeHoleMerger.mergeOverlapping(
                PcbScene3dDrillCutoutFilter.removeNestedCutouts(
                    cutouts.shapeHoles,
                    {
                        preparedPolygonCache: cutoutContext.preparedPolygonCache
                    }
                )
            )
        const shapeCutoutHoles = PcbScene3dShapeHoleMerger.mergeOverlapping(
            PcbScene3dDrillCutoutFilter.removeNestedCutouts(
                authored.shapeHoles.concat(cutouts.shapeHoles),
                { preparedPolygonCache: cutoutContext.preparedPolygonCache }
            )
        )
        for (const hole of shapeCutoutHoles) {
            shape.holes.push(PcbScene3dShapePathFactory.buildPath(THREE, hole))
        }

        const geometry = PcbScene3dSilkscreenFactory.#cutGeometry(
            THREE,
            PcbScene3dShapeHoleGeometryCleaner.removeCoveredHoleCenters(
                THREE,
                PcbScene3dShapeGeometryFactory.flat(THREE, shape),
                physicalShapeCutoutHoles,
                { preparedPolygonCache: cutoutContext.preparedPolygonCache }
            ),
            // Whatever lies across the outline or across another hole is cut
            // out of the triangles, so it cannot change the outline or drop a
            // hole that it touches.
            PcbScene3dPolygonOverlap.filterOverlapping(shapeCutoutHoles).concat(
                PcbScene3dDrillCutoutFilter.removeNestedCutouts(
                    authored.clippingHoles.concat(cutouts.clippingHoles),
                    { preparedPolygonCache: cutoutContext.preparedPolygonCache }
                )
            )
        )
        const mesh = new THREE.Mesh(geometry, material)
        mesh.position.set(0, 0, z)
        return mesh
    }

    /**
     * Splits drill cutouts into safe shape holes and fallback clip polygons.
     * @param {{ x: number, y: number }[][]} drillCutouts
     * @param {{ x: number, y: number }[]} contourPoints
     * @param {PcbScene3dSilkscreenCutoutContext} cutoutContext
     * @returns {{ shapeHoles: { x: number, y: number }[][], clippingHoles: { x: number, y: number }[][] }}
     */
    static #partitionDrillCutouts(drillCutouts, contourPoints, cutoutContext) {
        const shapeHoles = []
        const clippingHoles = []

        for (const cutout of Array.isArray(drillCutouts) ? drillCutouts : []) {
            if (cutoutContext.isHoleInsideContour(cutout, contourPoints)) {
                shapeHoles.push(cutout)
                continue
            }

            clippingHoles.push(cutout)
        }

        return { shapeHoles, clippingHoles }
    }

    /**
     * Cuts outlines out of a flat geometry, exactly along their edges.
     * @param {any} THREE
     * @param {any} geometry Flat geometry.
     * @param {{ x: number, y: number }[][]} cutouts Outlines.
     * @returns {any} The same geometry when no outline touches it.
     */
    static #cutGeometry(THREE, geometry, cutouts) {
        if (!cutouts.length || !geometry?.getAttribute) return geometry

        const position = (
            geometry.index ? geometry.toNonIndexed() : geometry
        ).getAttribute('position')
        const remaining =
            position?.count &&
            PcbScene3dSilkscreenCutoutContext.createCutter(cutouts).cut(
                position.array
            )
        if (!remaining) return geometry

        const cut = new THREE.BufferGeometry()
        cut.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(remaining, 3)
        )
        cut.computeVertexNormals?.()
        return cut
    }

    /**
     * Builds one rectangular fallback fill mesh.
     * @param {any} THREE
     * @param {{ x1?: number, y1?: number, x2?: number, y2?: number }} fill
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @param {any} material
     * @returns {any}
     */
    static #buildBoxFillMesh(
        THREE,
        fill,
        z,
        normalizeBoardPoint,
        mirrorY,
        material
    ) {
        const center = PcbScene3dSilkscreenFactory.#normalizePoint(
            normalizeBoardPoint,
            (Number(fill.x1 || 0) + Number(fill.x2 || 0)) / 2,
            (Number(fill.y1 || 0) + Number(fill.y2 || 0)) / 2,
            mirrorY
        )
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(
                Math.max(
                    Math.abs(Number(fill.x2 || 0) - Number(fill.x1 || 0)),
                    1
                ),
                Math.max(
                    Math.abs(Number(fill.y2 || 0) - Number(fill.y1 || 0)),
                    1
                ),
                PcbScene3dSilkscreenFactory.#FILL_THICKNESS_MIL
            ),
            material
        )
        mesh.position.set(center.x, center.y, z)
        return mesh
    }

    /**
     * Normalizes authored polygon fill points.
     * @param {{ points?: { x: number, y: number }[], holes?: { x: number, y: number }[][] }} fill
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @param {boolean} forcePolygon
     * @returns {{ x: number, y: number }[]}
     */
    static #normalizeFillPoints(
        fill,
        normalizeBoardPoint,
        mirrorY,
        forcePolygon
    ) {
        if (!Array.isArray(fill?.points)) {
            return (Array.isArray(fill?.holes) && fill.holes.length) ||
                forcePolygon
                ? PcbScene3dSilkscreenFactory.#normalizeRectangleFillPoints(
                      fill,
                      normalizeBoardPoint,
                      mirrorY
                  )
                : []
        }

        return PcbScene3dShapePathFactory.normalizeShapePoints(
            fill.points,
            normalizeBoardPoint,
            mirrorY
        )
    }

    /**
     * Normalizes one rectangular fill into polygon points when it needs holes.
     * @param {{ x1?: number, y1?: number, x2?: number, y2?: number }} fill
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @returns {{ x: number, y: number }[]}
     */
    static #normalizeRectangleFillPoints(fill, normalizeBoardPoint, mirrorY) {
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
            PcbScene3dSilkscreenFactory.#normalizePoint(
                normalizeBoardPoint,
                x1,
                y1,
                mirrorY
            ),
            PcbScene3dSilkscreenFactory.#normalizePoint(
                normalizeBoardPoint,
                x2,
                y1,
                mirrorY
            ),
            PcbScene3dSilkscreenFactory.#normalizePoint(
                normalizeBoardPoint,
                x2,
                y2,
                mirrorY
            ),
            PcbScene3dSilkscreenFactory.#normalizePoint(
                normalizeBoardPoint,
                x1,
                y2,
                mirrorY
            )
        ]
    }

    /**
     * Normalizes authored polygon fill holes.
     * @param {{ holes?: { x: number, y: number }[][] }} fill
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @returns {{ x: number, y: number }[][]}
     */
    static #normalizeFillHoles(fill, normalizeBoardPoint, mirrorY) {
        if (!Array.isArray(fill?.holes)) {
            return []
        }

        return fill.holes
            .map((hole) =>
                PcbScene3dSilkscreenFactory.#normalizePointList(
                    hole,
                    normalizeBoardPoint,
                    mirrorY
                )
            )
            .filter((hole) => hole.length >= 3)
    }

    /**
     * Normalizes side-level cutouts into local silkscreen polygons.
     * @param {{ x?: number, y?: number }[][] | undefined} cutouts
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @returns {{ x: number, y: number }[][]}
     */
    static #normalizeCutouts(cutouts, normalizeBoardPoint, mirrorY) {
        if (!Array.isArray(cutouts)) {
            return []
        }

        return cutouts
            .map((cutout) =>
                PcbScene3dSilkscreenFactory.#normalizePointList(
                    cutout,
                    normalizeBoardPoint,
                    mirrorY
                )
            )
            .filter((cutout) => cutout.length >= 3)
    }

    /**
     * Normalizes one authored point list.
     * @param {{ x?: number, y?: number }[]} points
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @returns {{ x: number, y: number }[]}
     */
    static #normalizePointList(points, normalizeBoardPoint, mirrorY) {
        return (Array.isArray(points) ? points : [])
            .map((point) =>
                PcbScene3dSilkscreenFactory.#normalizePoint(
                    normalizeBoardPoint,
                    Number(point?.x || 0),
                    Number(point?.y || 0),
                    mirrorY
                )
            )
            .filter(
                (point) => Number.isFinite(point.x) && Number.isFinite(point.y)
            )
    }

    /**
     * Builds the mesh of some strokes without the cutouts of the side.
     * @param {any} THREE
     * @param {PcbScene3dStrokeBuilder} strokes
     * @param {any} material
     * @param {PcbScene3dSilkscreenCutoutContext} cutoutContext
     * @param {typeof import('./PcbScene3dInkProfile.mjs').PcbScene3dInkProfile} [profile] Raised ink for printed artwork.
     * @returns {any | null}
     */
    static #buildStrokeMesh(THREE, strokes, material, cutoutContext, profile) {
        const positions = cutoutContext.cutter.remaining(strokes.build())
        if (!positions.length) {
            return null
        }

        if (profile)
            return new THREE.Mesh(profile.geometry(THREE, positions), material)
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(positions, 3)
        )
        // Only the material that stands in for the basic one is lit.
        if (!THREE.MeshBasicMaterial) {
            PcbScene3dFlatNormals.compute(THREE, geometry)
        }

        return new THREE.Mesh(geometry, material)
    }

    /**
     * Builds one shared silkscreen material.
     * @param {any} THREE
     * @param {number} [color]
     * @param {typeof import('./PcbScene3dInkProfile.mjs').PcbScene3dInkProfile} [profile] Raised ink for printed artwork.
     * @returns {any}
     */
    static #buildMaterial(
        THREE,
        color = PcbScene3dSilkscreenFactory.#DEFAULT_SILKSCREEN_COLOR,
        profile
    ) {
        const Material = profile
            ? THREE.MeshStandardMaterial
            : THREE.MeshBasicMaterial || THREE.MeshStandardMaterial
        const materialOptions = {
            color,
            transparent: false,
            opacity: 1,
            toneMapped: false,
            fog: false,
            side: THREE.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: -3,
            polygonOffsetUnits: -3
        }

        if (Material === THREE.MeshStandardMaterial) {
            Object.assign(
                materialOptions,
                profile
                    ? PcbScene3dMaterialFinish.printedInkProperties()
                    : PcbScene3dMaterialFinish.glossySilkscreenProperties()
            )
        }

        return new Material(materialOptions)
    }

    /**
     * Resolves a safe RGB material color.
     * @param {unknown} color
     * @returns {number}
     */
    static #resolveMaterialColor(color) {
        const numericColor = Number(color)

        return Number.isInteger(numericColor) &&
            numericColor >= 0 &&
            numericColor <= 0xffffff
            ? numericColor
            : PcbScene3dSilkscreenFactory.#DEFAULT_SILKSCREEN_COLOR
    }

    /**
     * Normalizes one board point and optionally mirrors underside primitives.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {number} x
     * @param {number} y
     * @param {boolean} mirrorY
     * @returns {{ x: number, y: number }}
     */
    static #normalizePoint(normalizeBoardPoint, x, y, mirrorY) {
        const point = normalizeBoardPoint(x, y)

        return { x: point.x, y: mirrorY ? -point.y : point.y }
    }
}
