const BOARD_NORMAL_ROTATIONS_DEG = new Map([
    ['x+', { x: 0, y: -90 }],
    ['x-', { x: 0, y: 90 }],
    ['y+', { x: 90, y: 0 }],
    ['y-', { x: -90, y: 0 }],
    ['z-', { x: 180, y: 0 }]
])

/**
 * @typedef {{ minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number }} ModelBounds
 */

/**
 * Aligns a loaded model as its placement states it: the direction that points
 * away from the board, the point that lies on the stated position, and the
 * size the model has to fill. The 3D view and the assembly export share these
 * rules. They apply after the scale and the rotation of the model and before
 * its offset, and measure all meshes of a model together.
 */
export class PcbScene3dModelAlignment {
    /**
     * Resolves the rotation that turns the stated direction to the top.
     * @param {{ boardNormalDirection?: string } | null | undefined} modelTransform Model transform.
     * @returns {{ x: number, y: number } | null} Right-handed angles in degrees, or `null` for a model that already stands upright.
     */
    static rotationDeg(modelTransform) {
        const direction = String(modelTransform?.boardNormalDirection || '')

        return BOARD_NORMAL_ROTATIONS_DEG.get(direction.toLowerCase()) || null
    }

    /**
     * Resolves the point of the model that lies on the stated position.
     * @param {{ originPositionMil?: { x?: number, y?: number, z?: number }, originAlignment?: string } | null | undefined} modelTransform Model transform.
     * @param {ModelBounds} bounds Bounds of the turned model.
     * @returns {{ x: number, y: number, z: number } | null}
     */
    static origin(modelTransform, bounds) {
        const stated = modelTransform?.originPositionMil
        if (stated) {
            return {
                x: Number(stated.x || 0),
                y: Number(stated.y || 0),
                z: Number(stated.z || 0)
            }
        }

        const alignment = String(
            modelTransform?.originAlignment || ''
        ).toLowerCase()
        const isCentered = alignment === 'center'
        const isOnBoard = alignment === 'center_of_component_on_board_surface'
        if (
            (!isCentered && !isOnBoard) ||
            !PcbScene3dModelAlignment.#isMeasured(bounds)
        ) {
            return null
        }

        return {
            x: (bounds.minX + bounds.maxX) / 2,
            y: (bounds.minY + bounds.maxY) / 2,
            z: isCentered ? (bounds.minZ + bounds.maxZ) / 2 : bounds.minZ
        }
    }

    /**
     * Resolves the scale that brings the model to its stated size.
     * @param {{ targetSizeMil?: { x?: number, y?: number, z?: number }, objectFit?: string } | null | undefined} modelTransform Model transform.
     * @param {ModelBounds} bounds Bounds of the turned model.
     * @returns {{ x: number, y: number, z: number } | null}
     */
    static scale(modelTransform, bounds) {
        const target = modelTransform?.targetSizeMil
        if (!target || !PcbScene3dModelAlignment.#isMeasured(bounds)) {
            return null
        }

        const [x, y, z] = [
            [target.x, bounds.maxX - bounds.minX],
            [target.y, bounds.maxY - bounds.minY],
            [target.z, bounds.maxZ - bounds.minZ]
        ].map(([wanted, size]) => (size > 0 ? Number(wanted || 0) / size : 1))
        if (![x, y, z].every((value) => Number.isFinite(value) && value > 0)) {
            return null
        }
        if (String(modelTransform?.objectFit || '') === 'fill_bounds') {
            return { x, y, z }
        }

        const uniform = Math.min(x, y, z)
        return { x: uniform, y: uniform, z: uniform }
    }

    /**
     * Checks whether a placement states which point of its model lies on the
     * stated position. Such a model must not be moved onto the board.
     * @param {{ originPositionMil?: object, originAlignment?: string } | null | undefined} modelTransform Model transform.
     * @returns {boolean}
     */
    static statesOrigin(modelTransform) {
        return Boolean(
            modelTransform?.originPositionMil || modelTransform?.originAlignment
        )
    }

    /**
     * Aligns the model group of the 3D view.
     * @param {any} THREE Three.js namespace.
     * @param {any} modelGroup Model group that is scaled and turned, without a position.
     * @param {object | null | undefined} modelTransform Model transform.
     * @returns {any} Group to be moved by the offset, the given one for a model without alignment.
     */
    static wrap(THREE, modelGroup, modelTransform) {
        const rotation = PcbScene3dModelAlignment.rotationDeg(modelTransform)
        if (
            !rotation &&
            !modelTransform?.targetSizeMil &&
            !PcbScene3dModelAlignment.statesOrigin(modelTransform)
        ) {
            return modelGroup
        }

        const turnedGroup = new THREE.Group()
        const fittedGroup = new THREE.Group()
        turnedGroup.rotation.x = ((rotation?.x || 0) * Math.PI) / 180
        turnedGroup.rotation.y = ((rotation?.y || 0) * Math.PI) / 180
        turnedGroup.add(modelGroup)
        turnedGroup.updateMatrixWorld(true)

        const { min, max } = new THREE.Box3().setFromObject(turnedGroup, true)
        const bounds = {
            minX: min.x,
            maxX: max.x,
            minY: min.y,
            maxY: max.y,
            minZ: min.z,
            maxZ: max.z
        }
        const origin = PcbScene3dModelAlignment.origin(modelTransform, bounds)
        const scale = PcbScene3dModelAlignment.scale(modelTransform, bounds)
        if (origin) turnedGroup.position.set(-origin.x, -origin.y, -origin.z)
        if (scale) fittedGroup.scale.set(scale.x, scale.y, scale.z)
        fittedGroup.add(turnedGroup)

        return fittedGroup
    }

    /**
     * Checks whether bounds come from a model with at least one vertex.
     * @param {ModelBounds} bounds Model bounds.
     * @returns {boolean}
     */
    static #isMeasured(bounds) {
        return Number.isFinite(bounds.minX) && Number.isFinite(bounds.maxX)
    }
}
