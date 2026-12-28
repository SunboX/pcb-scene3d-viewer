import { PcbScene3dExternalModelSourceOriginPolicy } from './PcbScene3dExternalModelSourceOriginPolicy.mjs'
import { PcbScene3dModelAlignment } from './PcbScene3dModelAlignment.mjs'

/** One model-local pose, independent of the scene graph and the output format. */
export class PcbScene3dModelTransform {
    static #SOURCE_ORIGIN_SHIFT_EPSILON_MIL = 0.01
    static #SOURCE_Z_DEPTH_MIN_RATIO = 1.5

    /**
     * Resolve source-axis corrections against the unscaled bounds of all
     * parts of one STEP file. Its placements may use different orientations.
     * @param {object} placement One normalized model placement.
     * @param {object|null|undefined} bounds Imported model bounds in mils.
     * @param {object} sceneDescription Prepared PCB.
     * @returns {object} Resolved rotation, scale, offset and correction metadata.
     */
    static resolve(placement, bounds, sceneDescription) {
        const transform = placement?.modelTransform || {}
        const { rotationDeg, offsetMil, scale } = this.authored(transform)
        const repairs = {}
        if (
            !bounds ||
            placement?.externalModel?.preserveSourceOrigin ||
            String(placement?.externalModel?.origin || '').toLowerCase() !==
                'embedded'
        )
            return { rotationDeg, offsetMil, scale, repairs }

        const rotation = this.#resolveEmbeddedModelRotation(
            placement,
            bounds,
            rotationDeg
        )
        if (rotation !== rotationDeg)
            repairs.scene3dEmbeddedAxisTiltRepair = true
        const adjustment = this.#resolveEmbeddedSourceOriginAdjustment(
            placement,
            bounds,
            rotation
        )
        // These secondary origin corrections apply directly to the loaded
        // model. An explicit tilt or alignment establishes a different frame.
        if (
            String(sceneDescription?.sourceFormat || '')
                .trim()
                .toLowerCase() === 'altium' &&
            !placement?.tiltDeg &&
            !transform.targetSizeMil &&
            !PcbScene3dModelAlignment.rotationDeg(transform) &&
            !PcbScene3dModelAlignment.statesOrigin(transform)
        ) {
            const shift = Number(bounds.centerZ || 0) * 2
            if (
                this.#usesEmbeddedDepthAxisShift(placement, bounds) &&
                Math.abs(adjustment.offset.y - shift) <=
                    this.#SOURCE_ORIGIN_SHIFT_EPSILON_MIL
            ) {
                adjustment.offset.y = 0
                repairs.scene3dDepthAxisShiftMil = shift
            }
            if (
                this.#usesEmbeddedHalfTurnSourceOriginShift(
                    placement,
                    bounds
                ) &&
                Math.abs(adjustment.offset.y) <=
                    this.#SOURCE_ORIGIN_SHIFT_EPSILON_MIL
            ) {
                adjustment.offset.y = Number(bounds.centerY || 0) * 2
                repairs.scene3dHalfTurnSourceOriginShiftMil =
                    adjustment.offset.y
            }
        }
        for (const axis of ['x', 'y', 'z']) {
            rotationDeg[axis] = rotation[axis] + adjustment.rotationDeg[axis]
            offsetMil[axis] += adjustment.offset[axis]
        }
        return { rotationDeg, scale, offsetMil, repairs }
    }

    /**
     * Normalizes optional model transform metadata.
     * @param {object | null | undefined} modelTransform Model transform.
     * @returns {{ rotationDeg: { x: number, y: number, z: number }, offsetMil: { x: number, y: number, z: number }, dxMil: number, dyMil: number, dzMil: number, scale: { x: number, y: number, z: number } }}
     */
    static authored(modelTransform) {
        const offsetMil = this.#resolveModelOffset(modelTransform)

        return {
            rotationDeg: {
                x: Number(modelTransform?.rotationDeg?.x || 0),
                y: Number(modelTransform?.rotationDeg?.y || 0),
                z: Number(modelTransform?.rotationDeg?.z || 0)
            },
            offsetMil,
            dxMil: offsetMil.x,
            dyMil: offsetMil.y,
            dzMil: offsetMil.z,
            scale: this.#resolveModelScale(modelTransform)
        }
    }

    /**
     * Resolves model offset from current and legacy transform shapes.
     * @param {object | null | undefined} modelTransform Model transform.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #resolveModelOffset(modelTransform) {
        const offsetMil = modelTransform?.offsetMil || {}

        return {
            x: Number(offsetMil.x ?? modelTransform?.dxMil ?? 0),
            y: Number(offsetMil.y ?? modelTransform?.dyMil ?? 0),
            z: Number(offsetMil.z ?? modelTransform?.dzMil ?? 0)
        }
    }

    /**
     * Resolves model scale from current and legacy transform shapes.
     * @param {object | null | undefined} modelTransform Model transform.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #resolveModelScale(modelTransform) {
        const scale = modelTransform?.scale || {}

        return {
            x: Number(scale.x ?? 1) || 1,
            y: Number(scale.y ?? 1) || 1,
            z: Number(scale.z ?? 1) || 1
        }
    }

    /**
     * Adjusts embedded Altium models whose source geometry is authored with a
     * strong Z-origin bias. A signed X tilt lays those models flat correctly,
     * but source Z becomes lateral board Y. Strongly asymmetric source centers
     * also need an in-plane flip while preserving the body-origin offset
     * already encoded by the source geometry.
     * @param {{ externalModel?: { origin?: string } }} placement Placement metadata.
     * @param {object} bounds Imported model bounds in mils.
     * @param {{ x?: number }} modelRotation Model-local rotation.
     * @returns {{ offset: { x: number, y: number, z: number }, rotationDeg: { x: number, y: number, z: number } }}
     */
    static #resolveEmbeddedSourceOriginAdjustment(
        placement,
        bounds,
        modelRotation
    ) {
        const centerX = Number(bounds?.centerX || 0)
        const centerZ = Number(bounds?.centerZ || 0)
        const maxDimension = Math.max(
            Math.abs(Number(bounds?.sizeX || 0)),
            Math.abs(Number(bounds?.sizeY || 0)),
            Math.abs(Number(bounds?.sizeZ || 0))
        )

        if (
            PcbScene3dExternalModelSourceOriginPolicy.shouldSkipOwnerAnchoredAdjustment(
                placement
            ) ||
            this.#normalizeAngle(modelRotation?.x) !== 270 ||
            !Number.isFinite(centerX) ||
            !Number.isFinite(centerZ) ||
            !Number.isFinite(maxDimension) ||
            maxDimension <= 0 ||
            Math.abs(centerZ) <= maxDimension * 0.2
        ) {
            return this.#emptySourceOriginAdjustment()
        }

        if (Math.abs(centerX) > maxDimension * 0.2) {
            if (centerX * centerZ <= 0) {
                return {
                    offset: { x: centerX * 2, y: -centerZ * 2, z: 0 },
                    rotationDeg: { x: 0, y: 0, z: 180 }
                }
            }

            return {
                offset: { x: 0, y: 0, z: 0 },
                rotationDeg: { x: 0, y: 0, z: 180 }
            }
        }

        if (this.#isDominantSourceZExtension(bounds)) {
            return this.#emptySourceOriginAdjustment()
        }

        return {
            offset: { x: 0, y: centerZ * 2, z: 0 },
            rotationDeg: { x: 0, y: 0, z: 0 }
        }
    }

    /**
     * Removes a duplicated quarter-turn when the imported STEP assembly has
     * already exchanged its authored depth and height axes. Native STEP point
     * envelopes describe pre-assembly coordinates, while the importer returns
     * the fully placed mesh, so comparing both frames is required before
     * applying the separate Altium body tilt.
     * @param {{ externalModel?: { origin?: string }, projection?: { source?: string, boundsMil?: { depth?: number, height?: number } } }} placement Placement metadata.
     * @param {object} bounds Imported model bounds in mils.
     * @param {{ x?: number, y?: number, z?: number }} modelRotation Authored model rotation.
     * @returns {{ x?: number, y?: number, z?: number }}
     */
    static #resolveEmbeddedModelRotation(placement, bounds, modelRotation) {
        const projectionBounds = placement?.projection?.boundsMil || {}
        const sourceY = Math.abs(Number(bounds.sizeY || 0))
        const sourceZ = Math.abs(Number(bounds.sizeZ || 0))
        const projectedDepth = Math.abs(Number(projectionBounds.depth || 0))
        const projectedHeight = Math.abs(Number(projectionBounds.height || 0))
        const tilt = this.#normalizeAngle(modelRotation?.x)
        const directError =
            this.#relativeDimensionError(sourceY, projectedDepth) +
            this.#relativeDimensionError(sourceZ, projectedHeight)
        const exchangedError =
            this.#relativeDimensionError(sourceY, projectedHeight) +
            this.#relativeDimensionError(sourceZ, projectedDepth)

        if (
            String(placement?.projection?.source || '').toLowerCase() !==
                'model-bounds' ||
            (tilt !== 90 && tilt !== 270) ||
            Math.min(sourceY, sourceZ, projectedDepth, projectedHeight) <= 0 ||
            Math.max(projectedDepth, projectedHeight) /
                Math.min(projectedDepth, projectedHeight) <
                1.25 ||
            exchangedError > 0.2 ||
            directError - exchangedError < 0.5
        ) {
            return modelRotation
        }

        return { ...modelRotation, x: 0 }
    }

    /**
     * Measures a scale-independent dimension mismatch.
     * @param {number} actual Imported dimension.
     * @param {number} expected Authored dimension.
     * @returns {number}
     */
    static #relativeDimensionError(actual, expected) {
        return Math.abs(actual - expected) / Math.max(actual, expected, 1)
    }

    /**
     * Checks whether source Z is the model's intentional edge-extension axis
     * instead of a square-package source-origin bias.
     * @param {{ sizeX?: number, sizeY?: number, sizeZ?: number } | null} bounds Source bounds.
     * @returns {boolean}
     */
    static #isDominantSourceZExtension(bounds) {
        const sourceZ = Math.abs(Number(bounds?.sizeZ || 0))
        const lateralSize = Math.max(
            Math.abs(Number(bounds?.sizeX || 0)),
            Math.abs(Number(bounds?.sizeY || 0))
        )

        return (
            Number.isFinite(sourceZ) &&
            Number.isFinite(lateralSize) &&
            lateralSize > 0 &&
            sourceZ > lateralSize * 2
        )
    }

    /**
     * Returns the neutral embedded-source adjustment shape.
     * @returns {{ offset: { x: number, y: number, z: number }, rotationDeg: { x: number, y: number, z: number } }}
     */
    static #emptySourceOriginAdjustment() {
        return {
            offset: { x: 0, y: 0, z: 0 },
            rotationDeg: { x: 0, y: 0, z: 0 }
        }
    }

    /**
     * Normalizes one angle into [0, 360).
     * @param {number | string | undefined} angle Source angle.
     * @returns {number}
     */
    static #normalizeAngle(angle) {
        const normalized = Number(angle || 0) % 360

        return normalized < 0 ? normalized + 360 : normalized
    }

    /**
     * Checks whether a half-turn embedded model needs mirrored source Y.
     * @param {object | null | undefined} placement External placement.
     * @param {object | null} bounds Source model bounds in mil.
     * @returns {boolean}
     */
    static #usesEmbeddedHalfTurnSourceOriginShift(placement, bounds) {
        const rotation = placement?.modelTransform?.rotationDeg || {}
        const centerX = Number(bounds?.centerX || 0)
        const centerY = Number(bounds?.centerY || 0)
        const sizeX = Math.abs(Number(bounds?.sizeX || 0))
        const sizeY = Math.abs(Number(bounds?.sizeY || 0))
        const sizeZ = Math.abs(Number(bounds?.sizeZ || 0))
        const maxDimension = Math.max(sizeX, sizeY, sizeZ)

        return (
            this.#normalizeAngle(rotation.x) === 180 &&
            Number.isFinite(centerX) &&
            Number.isFinite(centerY) &&
            Number.isFinite(sizeX) &&
            Number.isFinite(sizeY) &&
            Number.isFinite(sizeZ) &&
            maxDimension > 0 &&
            Math.abs(centerY) > this.#SOURCE_ORIGIN_SHIFT_EPSILON_MIL &&
            Math.abs(centerX) <= maxDimension * 0.25 &&
            Math.abs(centerY) <= maxDimension * 0.25
        )
    }

    /**
     * Checks whether source-origin correction is acting on connector depth.
     * @param {object | null | undefined} placement External placement.
     * @param {object | null} bounds Source model bounds in mil.
     * @returns {boolean}
     */
    static #usesEmbeddedDepthAxisShift(placement, bounds) {
        const rotation = placement?.modelTransform?.rotationDeg || {}
        const centerX = Number(bounds?.centerX || 0)
        const centerZ = Number(bounds?.centerZ || 0)
        const sizeX = Math.abs(Number(bounds?.sizeX || 0))
        const sizeY = Math.abs(Number(bounds?.sizeY || 0))
        const sizeZ = Math.abs(Number(bounds?.sizeZ || 0))
        const maxDimension = Math.max(sizeX, sizeY, sizeZ)

        return (
            this.#normalizeAngle(rotation.x) === 270 &&
            Number.isFinite(centerX) &&
            Number.isFinite(centerZ) &&
            Number.isFinite(sizeX) &&
            Number.isFinite(sizeY) &&
            Number.isFinite(sizeZ) &&
            maxDimension > 0 &&
            sizeY > 0 &&
            Math.abs(centerX) <= maxDimension * 0.2 &&
            Math.abs(centerZ) > maxDimension * 0.2 &&
            sizeZ > sizeY * this.#SOURCE_Z_DEPTH_MIN_RATIO &&
            sizeX > sizeY * this.#SOURCE_Z_DEPTH_MIN_RATIO
        )
    }
}
