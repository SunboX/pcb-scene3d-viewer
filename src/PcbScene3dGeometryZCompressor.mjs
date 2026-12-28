import { PcbScene3dSurfaceStack } from './PcbScene3dSurfaceStack.mjs'
// Position buffers hold 32-bit numbers, so a flat mesh on the center lies
// slightly above or below it, depending on the thickness of the board.
const CENTER_TOLERANCE_MIL = 0.001

/**
 * Compresses mesh geometry along Z while keeping its XY topology unchanged.
 */
export class PcbScene3dGeometryZCompressor {
    /**
     * Seat the visible walls in the mask over the substrate. Use the same
     * outward top for flat meshes and the upper face of extruded ones.
     * @param {any | null} mesh Mesh with a position attribute.
     * @param {number} sourceCenterZ Original geometry center Z.
     * @param {number} [rise] Extra height of the outer face.
     * @returns {void}
     */
    static compressMaskCoveredCopperMesh(mesh, sourceCenterZ, rise = 0) {
        const base = sourceCenterZ - PcbScene3dSurfaceStack.copperCenter
        const height = PcbScene3dSurfaceStack.covered + rise
        const thickness = height - PcbScene3dSurfaceStack.mask
        this.compressMesh(
            mesh,
            sourceCenterZ,
            base + height - thickness / 2,
            thickness
        )
    }

    /**
     * Rewrites one mesh's position buffer to a new center and thickness. What
     * lies on the source center moves up with the outer face. The normals of
     * the mesh have to be computed anew afterwards.
     * @param {any | null} mesh Mesh with a position attribute.
     * @param {number} sourceCenterZ Original geometry center Z.
     * @param {number} targetCenterZ New geometry center Z.
     * @param {number} targetThickness New geometry thickness.
     * @returns {void}
     */
    static compressMesh(mesh, sourceCenterZ, targetCenterZ, targetThickness) {
        const positions = mesh?.geometry?.attributes?.position?.array
        const halfThickness = Math.max(Number(targetThickness || 0), 0) / 2

        if (!positions) {
            return
        }

        const threshold = sourceCenterZ - CENTER_TOLERANCE_MIL
        const top = targetCenterZ + halfThickness
        const bottom = targetCenterZ - halfThickness
        for (let index = 2; index < positions.length; index += 3) {
            positions[index] = positions[index] >= threshold ? top : bottom
        }
        mesh.geometry.attributes.position.needsUpdate = true
    }
}
