import { PcbScene3dPrismCutter } from './PcbScene3dPrismCutter.mjs'

/** Subtracts vertical occlusion prisms without recursive triangle subdivision. */
export class PcbScene3dCopperOcclusionGeometry {
    /**
     * Clips every triangle, interpolating XYZ on its original plane.
     * @param {any} THREE Three.js namespace.
     * @param {any} geometry Source triangle geometry.
     * @param {object[][]} cutouts Normalized occlusion contours.
     * @param {PcbScene3dPrismCutter} [cutter] Cutter that was prepared for these contours.
     * @returns {any} Clipped or unchanged geometry.
     */
    static filter(THREE, geometry, cutouts, cutter) {
        if (
            !Array.isArray(cutouts) ||
            !cutouts.length ||
            !geometry?.getAttribute ||
            !THREE.BufferGeometry ||
            !THREE.Float32BufferAttribute
        )
            return geometry
        const source = geometry.index ? geometry.toNonIndexed() : geometry
        const position = source.getAttribute('position')
        if (!position?.count) return geometry
        const remaining = (cutter || new PcbScene3dPrismCutter(cutouts)).cut(
            position.array
        )
        if (source !== geometry) source.dispose?.()
        if (!remaining) return geometry
        const result = new THREE.BufferGeometry()
        result.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(remaining, 3)
        )
        return result
    }
}
