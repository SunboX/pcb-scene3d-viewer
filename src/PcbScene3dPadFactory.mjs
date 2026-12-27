import { PcbScene3dSurfaceStack } from './PcbScene3dSurfaceStack.mjs'
import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'
import { PcbScene3dAabbIndex } from './PcbScene3dAabbIndex.mjs'
import { PcbScene3dCopperPrismBuilder } from './PcbScene3dCopperPrismBuilder.mjs'
import { PcbScene3dCurveSegments } from './PcbScene3dCurveSegments.mjs'
import { PcbScene3dWorkProgress } from './PcbScene3dWorkProgress.mjs'
import { PcbScene3dDrillPathFactory } from './PcbScene3dDrillPathFactory.mjs'
import { PcbScene3dBoardEdgeCutoutBuilder } from './PcbScene3dBoardEdgeCutoutBuilder.mjs'
import { PcbScene3dCutoutGeometryFilter } from './PcbScene3dCutoutGeometryFilter.mjs'
import { PcbScene3dGeometryFaceRefiner } from './PcbScene3dGeometryFaceRefiner.mjs'
import { PcbScene3dHoleUnion } from './PcbScene3dHoleUnion.mjs'
import { PcbScene3dPadSurfaceShape } from './PcbScene3dPadSurfaceShape.mjs'
import { PcbScene3dPadSurfaceStack } from './PcbScene3dPadSurfaceStack.mjs'
import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'
import { PcbScene3dPadCopperSide } from './PcbScene3dPadCopperSide.mjs'

/**
 * Builds copper pad meshes for the interactive 3D PCB scene.
 */
export class PcbScene3dPadFactory {
    static #PAD_THICKNESS_MIL = PcbScene3dCopperPrismBuilder.thicknessMil()
    static #DRILL_SAMPLE_POINTS = 72
    static #CUTOUT_MAX_EDGE_LENGTH = 1.5
    static #CUTOUT_FACE_MAX_EDGE_LENGTH = 8
    static #MAX_CURVE_SEGMENTS = 16
    static #DISC_SEGMENTS = 28

    /**
     * Distance from the board midplane to the center of the outer copper.
     * @param {{ thicknessMil?: number }} board Board dimensions.
     * @returns {number} Distance in mils.
     */
    static copperCenterZ(board) {
        return (
            Number(board?.thicknessMil || 0) / 2 +
            PcbScene3dSurfaceStack.copperCenter
        )
    }

    /**
     * Distance to the exposed face of a pad, including its stacking offset.
     * @param {{ thicknessMil?: number }} board Board dimensions.
     * @param {number} lift Additional separation from overlapping pads in mils.
     * @returns {number} Positive distance in mils on either face.
     */
    static surfaceZ(board, lift) {
        return (
            PcbScene3dPadFactory.copperCenterZ(board) +
            lift +
            PcbScene3dPadFactory.#PAD_THICKNESS_MIL / 2
        )
    }

    /**
     * Builds the pad mesh group for one scene.
     * @param {any} THREE
     * @param {any[]} pads
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {{ side?: 'top' | 'bottom', mirrorY?: boolean, padFaces?: Map }} [options]
     * @returns {any}
     */
    static buildGroup(THREE, pads, z, normalizeBoardPoint, options = {}) {
        const group = new THREE.Group()
        const material = PcbScene3dMaterialFinish.buildExposedCopper(THREE)
        const geometryCache = new Map()
        const outlineNumbers = new Map()
        const side = PcbScene3dPadFactory.#normalizeSide(options?.side)
        const mirrorY = Boolean(options?.mirrorY)
        const detail = { pads: pads || [] }
        const cutoutsFor = this.drillLookup(detail.pads, mirrorY)
        const surfaceStack = new PcbScene3dPadSurfaceStack()

        const measure = PcbScene3dWorkProgress.forDetail(detail, options)
        for (const pad of measure('pads')) {
            if (!PcbScene3dPadFactory.hasVisibleSurface(pad, side)) {
                continue
            }

            const spec = PcbScene3dPadFactory.resolvePadSurfaceSpec(pad, side)
            const drillCutouts = cutoutsFor(pad, spec)
            const geometryKey = PcbScene3dPadFactory.#buildGeometryCacheKey(
                spec,
                drillCutouts,
                outlineNumbers
            )
            let geometry = geometryCache.get(geometryKey)
            if (!geometry) {
                geometry = PcbScene3dPadFactory.#buildGeometry(
                    THREE,
                    mirrorY ? PcbScene3dPadOutline.mirroredSpec(spec) : spec,
                    drillCutouts
                )
                geometryCache.set(geometryKey, geometry)
            }
            const point = PcbScene3dPadFactory.#normalizePoint(
                normalizeBoardPoint,
                Number(pad?.x || 0),
                Number(pad?.y || 0),
                mirrorY
            )
            const zOffset = surfaceStack.resolveLift(point, pad, spec, mirrorY)
            if (spec.hasHole && options.padFaces) {
                const key = PcbScene3dDrillPathFactory.circleKey(pad)
                const faces = options.padFaces.get(key) || {}
                const height = z + zOffset + this.#PAD_THICKNESS_MIL / 2
                faces[side] = Math.max(faces[side] ?? 0, height)
                options.padFaces.set(key, faces)
            }
            const root = new THREE.Group()
            const mesh = new THREE.Mesh(geometry, material)
            root.position.set(point.x, point.y, 0)
            root.rotation.z =
                (PcbScene3dPadFactory.#faceAngle(pad?.rotation, mirrorY) *
                    Math.PI) /
                180
            mesh.position.set(
                spec.offsetX,
                mirrorY ? -spec.offsetY : spec.offsetY,
                z + zOffset
            )
            if (geometry.type === 'CylinderGeometry') {
                mesh.rotation.x = Math.PI / 2
            }
            root.add(mesh)
            group.add(root)
        }

        return group
    }

    /**
     * Resolves the visible copper shape for one pad face.
     * @param {{ sizeTopX?: number, sizeTopY?: number, sizeMidX?: number, sizeMidY?: number, sizeBottomX?: number, sizeBottomY?: number, holeDiameter?: number, holeShape?: number | null, holeSlotLength?: number | null, holeRotation?: number | null, shapeTop?: number, shapeMid?: number, shapeBottom?: number, hasRoundedRect?: boolean, roundedRectShapeTop?: number | null, roundedRectShapeBottom?: number | null, cornerRadiusTop?: number | null, cornerRadiusBottom?: number | null, offsetTopX?: number, offsetTopY?: number, offsetBottomX?: number, offsetBottomY?: number }} pad
     * @param {'top' | 'bottom'} [side]
     * @returns {{ width: number, height: number, kind: 'circle' | 'rect' | 'rounded-rect' | 'polygon', radius: number, cornerRadius: number, regions?: number[][][][], offsetX: number, offsetY: number, hasHole: boolean, holeDiameter: number, holeSlotLength: number | null, holeRotation: number }}
     */
    static resolvePadSurfaceSpec(pad, side = 'top') {
        const normalizedSide = PcbScene3dPadFactory.#normalizeSide(side)
        const size = PcbScene3dPadFactory.#resolvePadSurfaceSize(
            pad,
            normalizedSide
        )

        return {
            ...PcbScene3dPadSurfaceShape.resolve(pad, size, normalizedSide),
            hasHole: Number(pad?.holeDiameter || 0) > 0,
            holeDiameter: Math.max(Number(pad?.holeDiameter || 0), 0),
            holeSlotLength:
                Number(pad?.holeSlotLength || 0) >
                Number(pad?.holeDiameter || 0)
                    ? Number(pad?.holeSlotLength || 0)
                    : null,
            holeRotation: Number(pad?.holeRotation || 0)
        }
    }

    /**
     * Resolves the visible copper size for one pad face.
     * @param {{ sizeTopX?: number, sizeTopY?: number, sizeMidX?: number, sizeMidY?: number, sizeBottomX?: number, sizeBottomY?: number, holeDiameter?: number }} pad
     * @param {'top' | 'bottom'} side
     * @returns {{ width: number, height: number }}
     */
    static #resolvePadSurfaceSize(pad, side) {
        const preferredWidth =
            side === 'bottom'
                ? Number(pad?.sizeBottomX || 0)
                : Number(pad?.sizeTopX || 0)
        const preferredHeight =
            side === 'bottom'
                ? Number(pad?.sizeBottomY || 0)
                : Number(pad?.sizeTopY || 0)
        const width =
            Number(
                preferredWidth ||
                    pad?.sizeMidX ||
                    (side === 'bottom' ? pad?.sizeTopX : pad?.sizeBottomX) ||
                    pad?.holeDiameter ||
                    0
            ) || 0
        const height =
            Number(
                preferredHeight ||
                    pad?.sizeMidY ||
                    (side === 'bottom' ? pad?.sizeTopY : pad?.sizeBottomY) ||
                    pad?.holeDiameter ||
                    0
            ) || 0
        const holeDiameter = Number(pad?.holeDiameter || 0)

        return {
            width: Math.max(width, holeDiameter, 1),
            height: Math.max(height, holeDiameter, 1)
        }
    }

    /**
     * Returns true when one pad has visible copper on the requested face.
     * @param {{ sizeTopX?: number, sizeTopY?: number, sizeMidX?: number, sizeMidY?: number, sizeBottomX?: number, sizeBottomY?: number, holeDiameter?: number, hasTopSolderMaskOpening?: boolean, hasBottomSolderMaskOpening?: boolean, hasTopPasteMaskOpening?: boolean, hasBottomPasteMaskOpening?: boolean }} pad
     * @param {'top' | 'bottom'} side
     * @returns {boolean}
     */
    static hasVisibleSurface(pad, side) {
        const maskOpening = PcbScene3dPadFactory.#resolveSurfaceOpening(
            pad,
            side
        )
        if (pad?.isSolderMaskOnly || maskOpening === false) {
            return false
        }

        return PcbScene3dPadCopperSide.reaches(pad, side)
    }

    /**
     * Resolves an explicit side-specific surface opening flag.
     * @param {{ hasTopSolderMaskOpening?: boolean, hasBottomSolderMaskOpening?: boolean, hasTopPasteMaskOpening?: boolean, hasBottomPasteMaskOpening?: boolean }} pad
     * @param {'top' | 'bottom'} side
     * @returns {boolean | null}
     */
    static #resolveSurfaceOpening(pad, side) {
        const solderMaskOpening =
            PcbScene3dPadFactory.#resolveSolderMaskOpening(pad, side)
        if (solderMaskOpening !== null) {
            return solderMaskOpening
        }

        const pasteFieldName =
            side === 'bottom'
                ? 'hasBottomPasteMaskOpening'
                : 'hasTopPasteMaskOpening'
        const alternatePasteFieldName =
            side === 'bottom'
                ? 'hasTopPasteMaskOpening'
                : 'hasBottomPasteMaskOpening'

        if (typeof pad?.[pasteFieldName] === 'boolean') {
            if (pad[pasteFieldName]) {
                return true
            }

            return pad?.[alternatePasteFieldName] === true ? false : null
        }

        return null
    }

    /**
     * Resolves an explicit side-specific solder-mask opening when available.
     * @param {{ hasTopSolderMaskOpening?: boolean, hasBottomSolderMaskOpening?: boolean }} pad
     * @param {'top' | 'bottom'} side
     * @returns {boolean | null}
     */
    static #resolveSolderMaskOpening(pad, side) {
        const fieldName =
            side === 'bottom'
                ? 'hasBottomSolderMaskOpening'
                : 'hasTopSolderMaskOpening'

        if (typeof pad?.[fieldName] === 'boolean') {
            return pad[fieldName]
        }

        return null
    }

    /**
     * Normalizes one face selector to a supported side.
     * @param {string | undefined} side
     * @returns {'top' | 'bottom'}
     */
    static #normalizeSide(side) {
        return String(side || 'top').toLowerCase() === 'bottom'
            ? 'bottom'
            : 'top'
    }

    /**
     * Normalizes one board point and optionally mirrors it for underside
     * copper groups before the parent face flip rotates them below the board.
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

    /**
     * Resolves a board angle in the axes of one face. The bottom face is drawn
     * mirrored and turned over afterwards, so its angles run the other way.
     * @param {unknown} angleDeg Board angle in degrees.
     * @param {boolean} mirrorY Whether the face is drawn mirrored.
     * @returns {number}
     */
    static #faceAngle(angleDeg, mirrorY) {
        const angle = Number(angleDeg || 0)
        return mirrorY ? -angle : angle
    }

    /**
     * Builds the geometry of one pad spec.
     * @param {any} THREE
     * @param {{ width: number, height: number, kind: 'circle' | 'rect' | 'rounded-rect', radius: number, cornerRadius: number, hasHole: boolean, holeDiameter: number, holeSlotLength: number | null, holeRotation: number }} spec
     * @param {{ x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }[]} drillCutouts
     * @returns {any}
     */
    static #buildGeometry(THREE, spec, drillCutouts) {
        let geometry
        if (
            spec.kind === 'polygon' ||
            PcbScene3dPadFactory.#doDrillsOverlap(THREE, drillCutouts)
        ) {
            geometry = PcbScene3dPadOutline.buildGeometry(
                THREE,
                PcbScene3dPadOutline.subtract(
                    spec.regions || [
                        [
                            PcbScene3dBoardEdgeCutoutBuilder.resolveShapePoints(
                                PcbScene3dPadFactory.#buildOuterShape(
                                    THREE,
                                    spec
                                )
                            ).map(({ x, y }) => [x, y])
                        ]
                    ],
                    drillCutouts.map((drillCutout) =>
                        PcbScene3dPadFactory.#resolveDrillCutoutPoints(
                            THREE,
                            drillCutout
                        ).map(({ x, y }) => [x, y])
                    )
                ),
                PcbScene3dPadFactory.#PAD_THICKNESS_MIL
            )
        } else if (spec.kind === 'circle' && !drillCutouts.length) {
            geometry = new THREE.CylinderGeometry(
                spec.radius,
                spec.radius,
                PcbScene3dPadFactory.#PAD_THICKNESS_MIL,
                PcbScene3dPadFactory.#DISC_SEGMENTS
            )
        } else {
            const { shape, shapeHoleCutouts, clippingCutouts } =
                PcbScene3dPadFactory.#buildShapeCutoutPlan(
                    THREE,
                    spec,
                    drillCutouts
                )
            for (const drillCutout of shapeHoleCutouts) {
                const drillHole = PcbScene3dDrillPathFactory.buildDrillPath(
                    THREE,
                    drillCutout
                )
                if (drillHole) {
                    shape.holes.push(drillHole)
                }
            }
            geometry = new THREE.ExtrudeGeometry(shape, {
                depth: PcbScene3dPadFactory.#PAD_THICKNESS_MIL,
                bevelEnabled: false,
                curveSegments: PcbScene3dPadFactory.#curveSegments(
                    spec,
                    drillCutouts
                ),
                steps: 1
            })
            geometry.translate?.(
                0,
                0,
                -PcbScene3dPadFactory.#PAD_THICKNESS_MIL / 2
            )
            geometry = PcbScene3dCutoutGeometryFilter.filter(
                THREE,
                geometry,
                clippingCutouts,
                {
                    maxDepth: 10,
                    maxEdgeLength: PcbScene3dPadFactory.#CUTOUT_MAX_EDGE_LENGTH,
                    discardTerminalOverlaps: true
                }
            )
            if (clippingCutouts.length) {
                geometry = PcbScene3dGeometryFaceRefiner.refine(
                    THREE,
                    geometry,
                    {
                        maxDepth: 8,
                        maxEdgeLength:
                            PcbScene3dPadFactory.#CUTOUT_FACE_MAX_EDGE_LENGTH
                    }
                )
            }
        }

        return geometry
    }

    /** Index the board's pad drills once and return cutouts in each land's axes. */
    static drillLookup(pads, mirrorY = false) {
        const index = this.#indexDrills(
            PcbScene3dDrillPathFactory.resolveBoardDrillSpecs({ pads })
        )
        return (pad, spec) =>
            this.#resolvePadDrillCutouts(pad, spec, index, mirrorY)
    }

    /**
     * Match mask openings to the actual edge tessellation. Three doubles
     * the segment count of each arc, including the two arcs of a circle.
     * @param {object[]} pads Pads used to index nearby drills.
     * @returns {(pad: object, spec: object) => number} Pieces per quarter turn.
     */
    static cornerSampler(pads) {
        const cutoutsFor = this.drillLookup(pads)
        return (pad, spec) => {
            if (spec.kind === 'polygon' || spec.kind === 'rect') return 0
            const holes = cutoutsFor(pad, spec)
            const circle = spec.kind === 'circle'
            if (circle && !holes.length) return this.#DISC_SEGMENTS / 4
            return this.#curveSegments(spec, holes) * (circle ? 1 : 2)
        }
    }

    /**
     * Resolves how finely the round parts of a pad are drawn.
     * @param {{ kind: 'circle' | 'rect' | 'rounded-rect', radius: number, cornerRadius: number }} spec
     * @param {{ diameter: number }[]} drillCutouts
     * @returns {number}
     */
    static #curveSegments(spec, drillCutouts) {
        const arcs = drillCutouts.map(({ diameter }) => ({
            radius: diameter / 2,
            sweep: Math.PI
        }))
        if (spec.kind === 'circle') {
            arcs.push({ radius: spec.radius, sweep: Math.PI })
        }
        if (spec.kind === 'rounded-rect') {
            arcs.push({ radius: spec.cornerRadius, sweep: Math.PI / 2 })
        }
        return PcbScene3dCurveSegments.resolve(
            arcs,
            PcbScene3dPadFactory.#MAX_CURVE_SEGMENTS
        )
    }

    /**
     * Tells whether drills of a pad overlap each other. They cannot become
     * separate holes of its shape then.
     * @param {any} THREE
     * @param {{ x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }[]} drillCutouts
     * @returns {boolean}
     */
    static #doDrillsOverlap(THREE, drillCutouts) {
        if (drillCutouts.length < 2) return false

        const holes = drillCutouts
            .map((drillCutout) => ({
                points: PcbScene3dPadFactory.#resolveDrillCutoutPoints(
                    THREE,
                    drillCutout
                )
            }))
            .filter(({ points }) => points.length >= 3)
        return PcbScene3dHoleUnion.groups(holes).length < holes.length
    }

    /**
     * Builds the outer pad shape and classifies drill cutouts.
     * @param {any} THREE
     * @param {{ width: number, height: number, kind: 'circle' | 'rect' | 'rounded-rect', radius: number, cornerRadius: number }} spec
     * @param {{ x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }[]} drillCutouts
     * @returns {{ shape: any, shapeHoleCutouts: { x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }[], clippingCutouts: { x: number, y: number }[][] }}
     */
    static #buildShapeCutoutPlan(THREE, spec, drillCutouts) {
        let baseShape = PcbScene3dPadFactory.#buildOuterShape(THREE, spec)
        if (!drillCutouts.length) {
            return {
                shape: baseShape,
                shapeHoleCutouts: [],
                clippingCutouts: []
            }
        }

        let contourPoints =
            PcbScene3dBoardEdgeCutoutBuilder.resolveShapePoints(baseShape)
        const shapeHoleCutouts = []
        const clippingCutouts = []

        for (const drillCutout of drillCutouts) {
            const cutoutPoints = PcbScene3dPadFactory.#resolveDrillCutoutPoints(
                THREE,
                drillCutout
            )
            if (
                PcbScene3dBoardEdgeCutoutBuilder.isHoleInsideContour(
                    cutoutPoints,
                    contourPoints
                )
            ) {
                shapeHoleCutouts.push(drillCutout)
                continue
            }

            const circularCutout =
                PcbScene3dPadFactory.#resolveCircularDrillCutout(drillCutout)
            if (circularCutout) {
                const notchedContour =
                    PcbScene3dBoardEdgeCutoutBuilder.applyCircularEdgeCutouts(
                        contourPoints,
                        [circularCutout]
                    )
                if (
                    !PcbScene3dPadFactory.#sameContourPoints(
                        contourPoints,
                        notchedContour
                    )
                ) {
                    contourPoints = notchedContour
                    baseShape =
                        PcbScene3dBoardEdgeCutoutBuilder.buildShapeFromPoints(
                            THREE,
                            contourPoints
                        )
                    continue
                }
            }

            clippingCutouts.push(cutoutPoints)
        }

        const finalShapeHoleCutouts = []
        const finalClippingCutouts = [...clippingCutouts]

        for (const drillCutout of shapeHoleCutouts) {
            const cutoutPoints = PcbScene3dPadFactory.#resolveDrillCutoutPoints(
                THREE,
                drillCutout
            )
            if (
                PcbScene3dBoardEdgeCutoutBuilder.isHoleInsideContour(
                    cutoutPoints,
                    contourPoints
                )
            ) {
                finalShapeHoleCutouts.push(drillCutout)
            } else {
                finalClippingCutouts.push(cutoutPoints)
            }
        }

        return {
            shape: baseShape,
            shapeHoleCutouts: finalShapeHoleCutouts,
            clippingCutouts: finalClippingCutouts
        }
    }

    /**
     * Checks whether two sampled contours have the same vertices.
     * @param {{ x: number, y: number }[]} first
     * @param {{ x: number, y: number }[]} second
     * @returns {boolean}
     */
    static #sameContourPoints(first, second) {
        if (!Array.isArray(first) || !Array.isArray(second)) {
            return false
        }

        if (first.length !== second.length) {
            return false
        }

        return first.every(
            (point, index) =>
                Math.hypot(
                    Number(point?.x || 0) - Number(second[index]?.x || 0),
                    Number(point?.y || 0) - Number(second[index]?.y || 0)
                ) <= 0.001
        )
    }

    /**
     * Resolves polygon points for one local drill cutout.
     * @param {any} THREE
     * @param {{ x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }} drillCutout
     * @returns {{ x: number, y: number }[]}
     */
    static #resolveDrillCutoutPoints(THREE, drillCutout) {
        const circularCutout =
            PcbScene3dPadFactory.#resolveCircularDrillCutout(drillCutout)
        if (circularCutout) {
            return PcbScene3dBoardEdgeCutoutBuilder.buildCircularCutoutPoints(
                circularCutout.centerX,
                circularCutout.centerY,
                circularCutout.radius
            )
        }

        return (
            PcbScene3dDrillPathFactory.buildDrillPath(
                THREE,
                drillCutout
            )?.getPoints?.(PcbScene3dPadFactory.#DRILL_SAMPLE_POINTS) || []
        ).map((point) => ({
            x: Number(point.x || 0),
            y: Number(point.y || 0)
        }))
    }

    /**
     * Resolves one local circular drill descriptor.
     * @param {{ x?: number, y?: number, diameter?: number, slotLength?: number | null }} drillCutout
     * @returns {{ centerX: number, centerY: number, radius: number } | null}
     */
    static #resolveCircularDrillCutout(drillCutout) {
        const diameter = Number(drillCutout?.diameter || 0)
        if (
            diameter <= 0 ||
            Number(drillCutout?.slotLength || 0) > diameter + 0.001
        ) {
            return null
        }

        return {
            centerX: Number(drillCutout?.x || 0),
            centerY: Number(drillCutout?.y || 0),
            radius: Math.max(diameter / 2, 0.6)
        }
    }

    /**
     * Resolves drill apertures that intersect one pad's local copper face.
     * @param {{ x?: number, y?: number, rotation?: number | null }} pad
     * @param {{ width: number, height: number, kind: 'circle' | 'rect' | 'rounded-rect', radius: number, offsetX: number, offsetY: number }} spec
     * @param {PcbScene3dAabbIndex} boardDrills Drills of the board.
     * @param {boolean} mirrorY
     * @returns {{ x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }[]}
     */
    static #resolvePadDrillCutouts(pad, spec, boardDrills, mirrorY) {
        const x = Number(pad?.x || 0)
        const y = Number(pad?.y || 0)
        const reach =
            Math.hypot(Number(spec.offsetX || 0), Number(spec.offsetY || 0)) +
            Math.hypot(Number(spec.width || 0), Number(spec.height || 0)) / 2

        return boardDrills
            .query(
                {
                    minX: x - reach,
                    maxX: x + reach,
                    minY: y - reach,
                    maxY: y + reach
                },
                { epsilon: 0.01, stable: true }
            )
            .map((drillSpec) =>
                PcbScene3dPadFactory.#toPadLocalDrillCutout(
                    pad,
                    spec,
                    drillSpec,
                    mirrorY
                )
            )
            .filter((drillSpec) =>
                PcbScene3dPadFactory.#drillTouchesPadSurface(drillSpec, spec)
            )
    }

    /**
     * Indexes the drills of a board by the square that each of them can reach.
     * @param {{ x: number, y: number, diameter: number, slotLength?: number | null }[]} drills Drills of the board.
     * @returns {PcbScene3dAabbIndex}
     */
    static #indexDrills(drills) {
        return new PcbScene3dAabbIndex(drills || [], {
            resolveBounds: (drill) => {
                const x = Number(drill?.x || 0)
                const y = Number(drill?.y || 0)
                const reach = PcbScene3dPadFactory.#resolveDrillReach(drill)
                return {
                    minX: x - reach,
                    maxX: x + reach,
                    minY: y - reach,
                    maxY: y + reach
                }
            }
        })
    }

    /**
     * Converts one board-space drill aperture into pad-local shape space.
     * @param {{ x?: number, y?: number, rotation?: number | null }} pad
     * @param {{ offsetX: number, offsetY: number }} spec
     * @param {{ x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }} drillSpec
     * @param {boolean} mirrorY
     * @returns {{ x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }}
     */
    static #toPadLocalDrillCutout(pad, spec, drillSpec, mirrorY) {
        const padRotationDeg = PcbScene3dPadFactory.#faceAngle(
            pad?.rotation,
            mirrorY
        )
        const relative = {
            x: Number(drillSpec?.x || 0) - Number(pad?.x || 0),
            y: Number(drillSpec?.y || 0) - Number(pad?.y || 0)
        }
        if (mirrorY) {
            relative.y *= -1
        }

        const local = PcbScene3dPadFactory.#rotatePoint(
            relative,
            -padRotationDeg
        )
        const localOffsetY = mirrorY ? -spec.offsetY : spec.offsetY
        const diameter = Number(drillSpec?.diameter || 0)
        const slotLength =
            Number(drillSpec?.slotLength || 0) > diameter
                ? Number(drillSpec.slotLength || 0)
                : null

        return {
            x: local.x - spec.offsetX,
            y: local.y - localOffsetY,
            diameter,
            slotLength,
            rotationDeg: PcbScene3dPadFactory.#normalizeAngle(
                PcbScene3dPadFactory.#faceAngle(
                    drillSpec?.rotationDeg,
                    mirrorY
                ) - padRotationDeg
            )
        }
    }

    /**
     * Checks whether a local drill aperture overlaps the pad's surface bounds.
     * @param {{ x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }} drillSpec
     * @param {{ width: number, height: number, kind: 'circle' | 'rect' | 'rounded-rect', radius: number }} spec
     * @returns {boolean}
     */
    static #drillTouchesPadSurface(drillSpec, spec) {
        if (Number(drillSpec?.diameter || 0) <= 0) {
            return false
        }

        const bounds = PcbScene3dPadFactory.#resolveDrillBounds(drillSpec)
        const halfWidth = Number(spec.width || 0) / 2
        const halfHeight = Number(spec.height || 0) / 2
        const boundsOverlap =
            bounds.maxX >= -halfWidth &&
            bounds.minX <= halfWidth &&
            bounds.maxY >= -halfHeight &&
            bounds.minY <= halfHeight
        if (!boundsOverlap) {
            return false
        }

        if (spec.kind !== 'circle') {
            return true
        }

        return (
            Math.hypot(Number(drillSpec.x || 0), Number(drillSpec.y || 0)) <=
            Number(spec.radius || 0) +
                PcbScene3dPadFactory.#resolveDrillReach(drillSpec)
        )
    }

    /**
     * Resolves the axis-aligned local bounds of one drill aperture.
     * @param {{ x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }} drillSpec
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static #resolveDrillBounds(drillSpec) {
        const radius = Math.max(Number(drillSpec.diameter || 0) / 2, 0)
        const halfTrack = Math.max(
            (Number(drillSpec.slotLength || 0) -
                Number(drillSpec.diameter || 0)) /
                2,
            0
        )
        const rotationRad = (Number(drillSpec.rotationDeg || 0) * Math.PI) / 180
        const extentX = Math.abs(Math.cos(rotationRad)) * halfTrack + radius
        const extentY = Math.abs(Math.sin(rotationRad)) * halfTrack + radius

        return {
            minX: Number(drillSpec.x || 0) - extentX,
            maxX: Number(drillSpec.x || 0) + extentX,
            minY: Number(drillSpec.y || 0) - extentY,
            maxY: Number(drillSpec.y || 0) + extentY
        }
    }

    /**
     * Resolves a conservative radial reach for one drill aperture.
     * @param {{ diameter: number, slotLength?: number | null }} drillSpec
     * @returns {number}
     */
    static #resolveDrillReach(drillSpec) {
        return (
            Math.max(
                Number(drillSpec.diameter || 0),
                Number(drillSpec.slotLength || 0)
            ) / 2
        )
    }

    /**
     * Rotates one 2D point around the origin.
     * @param {{ x: number, y: number }} point
     * @param {number} angleDeg
     * @returns {{ x: number, y: number }}
     */
    static #rotatePoint(point, angleDeg) {
        const angleRad = (Number(angleDeg || 0) * Math.PI) / 180
        const cos = Math.cos(angleRad)
        const sin = Math.sin(angleRad)

        return {
            x: point.x * cos - point.y * sin,
            y: point.x * sin + point.y * cos
        }
    }

    /**
     * Builds a cache key that includes pad geometry and local drill cutouts.
     * @param {{ width: number, height: number, kind: 'circle' | 'rect' | 'rounded-rect', cornerRadius: number, holeDiameter: number, holeSlotLength: number | null, holeRotation: number }} spec
     * @param {{ x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }[]} drillCutouts
     * @param {Map<object | string, number>} outlineNumbers Numbers of the outlines seen so far.
     * @returns {string}
     */
    static #buildGeometryCacheKey(spec, drillCutouts, outlineNumbers) {
        const drillKey = (drillCutouts || [])
            .map((drillSpec) =>
                [
                    Number(drillSpec.x || 0).toFixed(4),
                    Number(drillSpec.y || 0).toFixed(4),
                    Number(drillSpec.diameter || 0).toFixed(4),
                    Number(drillSpec.slotLength || 0).toFixed(4),
                    Number(drillSpec.rotationDeg || 0).toFixed(4)
                ].join(',')
            )
            .join('|')

        return [
            spec.kind,
            spec.width.toFixed(4),
            spec.height.toFixed(4),
            spec.cornerRadius.toFixed(4),
            spec.holeDiameter.toFixed(4),
            Number(spec.holeSlotLength || 0).toFixed(4),
            spec.holeRotation.toFixed(4),
            PcbScene3dPadFactory.#outlineNumber(spec.regions, outlineNumbers),
            drillKey
        ].join(':')
    }

    /**
     * Resolves a number that only equal outlines have in common.
     * @param {number[][][][] | undefined} regions Outline regions. Many pads can refer to the same ones.
     * @param {Map<object | string, number>} outlineNumbers Numbers of the outlines seen so far.
     * @returns {number} Zero for pads without an outline of their own.
     */
    static #outlineNumber(regions, outlineNumbers) {
        if (!regions) return 0

        let number = outlineNumbers.get(regions)
        if (!number) {
            const text = JSON.stringify(regions)
            number = outlineNumbers.get(text) || outlineNumbers.size + 1
            outlineNumbers.set(text, number)
            outlineNumbers.set(regions, number)
        }
        return number
    }

    /**
     * Normalizes one angle into the inclusive `[0, 360)` range.
     * @param {number} angleDeg
     * @returns {number}
     */
    static #normalizeAngle(angleDeg) {
        const normalized = Number(angleDeg || 0) % 360
        return normalized < 0 ? normalized + 360 : normalized
    }

    /**
     * Builds one pad outline shape for extrusion.
     * @param {any} THREE
     * @param {{ width: number, height: number, kind: 'circle' | 'rect' | 'rounded-rect', radius: number, cornerRadius: number }} spec
     * @returns {any}
     */
    static #buildOuterShape(THREE, spec) {
        if (spec.kind === 'circle') {
            const shape = new THREE.Shape()
            shape.moveTo(spec.radius, 0)
            shape.absarc(0, 0, spec.radius, 0, Math.PI, false)
            shape.absarc(0, 0, spec.radius, Math.PI, Math.PI * 2, false)
            shape.closePath()
            return shape
        }

        if (spec.kind === 'rounded-rect') {
            return PcbScene3dPadFactory.#buildRoundedRectShape(THREE, spec)
        }

        return PcbScene3dPadFactory.#buildRectShape(THREE, spec)
    }

    /**
     * Builds one rectangular pad profile.
     * @param {any} THREE
     * @param {{ width: number, height: number }} spec
     * @returns {any}
     */
    static #buildRectShape(THREE, spec) {
        const halfWidth = spec.width / 2
        const halfHeight = spec.height / 2
        const shape = new THREE.Shape()

        shape.moveTo(-halfWidth, -halfHeight)
        shape.lineTo(halfWidth, -halfHeight)
        shape.lineTo(halfWidth, halfHeight)
        shape.lineTo(-halfWidth, halfHeight)
        shape.closePath()
        return shape
    }

    /**
     * Builds one rounded rectangular pad profile.
     * @param {any} THREE
     * @param {{ width: number, height: number, cornerRadius: number }} spec
     * @returns {any}
     */
    static #buildRoundedRectShape(THREE, spec) {
        const halfWidth = spec.width / 2
        const halfHeight = spec.height / 2
        const radius = Math.max(
            0,
            Math.min(spec.cornerRadius, halfWidth, halfHeight)
        )
        if (radius <= 0.001) {
            return PcbScene3dPadFactory.#buildRectShape(THREE, spec)
        }

        const shape = new THREE.Shape()
        shape.moveTo(-halfWidth + radius, -halfHeight)
        shape.lineTo(halfWidth - radius, -halfHeight)
        shape.absarc(
            halfWidth - radius,
            -halfHeight + radius,
            radius,
            -Math.PI / 2,
            0,
            false
        )
        shape.lineTo(halfWidth, halfHeight - radius)
        shape.absarc(
            halfWidth - radius,
            halfHeight - radius,
            radius,
            0,
            Math.PI / 2,
            false
        )
        shape.lineTo(-halfWidth + radius, halfHeight)
        shape.absarc(
            -halfWidth + radius,
            halfHeight - radius,
            radius,
            Math.PI / 2,
            Math.PI,
            false
        )
        shape.lineTo(-halfWidth, -halfHeight + radius)
        shape.absarc(
            -halfWidth + radius,
            -halfHeight + radius,
            radius,
            Math.PI,
            (Math.PI * 3) / 2,
            false
        )
        shape.closePath()
        return shape
    }
}
