import { PcbScene3dSurfaceStack as Stack } from './PcbScene3dSurfaceStack.mjs'

/** Revolve the copper or lacquer profile around an open bore, in local mils. */
export class PcbScene3dViaRelief {
    static #MAX_FILLET_MIL = 0.45

    /**
     * Round only the exposed inside edges. Keep the cylindrical throat,
     * both face heights and the outer contact with the pad unchanged.
     * @param {any} THREE Three.js namespace.
     * @param {number} inner Finished bore radius.
     * @param {number} outer Outside radius of the sleeve or via land.
     * @param {number} depth Axial span of the metal.
     * @param {number} segments Number of facets around the circumference.
     * @param {'through' | 'top' | 'bottom'} ends Exposed ends of this span.
     * @returns {any} Indexed annulus centered on the metal span.
     */
    static buildCopper(THREE, inner, outer, depth, segments, ends) {
        const half = depth / 2
        const radius = Math.min(
            this.#MAX_FILLET_MIL,
            (outer - inner) * 0.22,
            inner * 0.075,
            half * 0.5
        )
        const top = ends === 'bottom' ? 0 : radius
        const bottom = ends === 'top' ? 0 : radius
        return this.#revolve(
            THREE,
            [
                [outer, -half, -Math.PI],
                ...this.#mouth(inner, bottom, -half, -1),
                ...this.#mouth(inner, top, half, 1).reverse(),
                [outer, half, 0],
                [outer, half, Math.PI / 2],
                [outer, -half, Math.PI / 2]
            ],
            segments
        )
    }

    /**
     * Sample a tangent quarter circle from the flat face to the bore.
     * Its analytic normals meet both adjoining surfaces without a seam.
     * @param {number} inner Finished bore radius.
     * @param {number} radius Fillet radius, zero on a buried end.
     * @param {number} z Face height.
     * @param {number} side Outward Z direction.
     * @returns {number[][]} Radius, height and normal angle from +Z.
     */
    static #mouth(inner, radius, z, side) {
        const section = []
        const steps = radius > 0 ? 4 : 1
        for (let i = 0; i <= steps; i++) {
            const angle = (Math.PI * i) / (2 * steps)
            section.push([
                inner + radius * (1 - Math.sin(angle)),
                z - side * radius * (1 - Math.cos(angle)),
                side > 0 ? -angle : angle - Math.PI
            ])
        }
        return section
    }

    /**
     * The outermost edge meets the trace flush. The inside rolls over the
     * lip and returns to the plated wall. The opening stays clear throughout.
     * @param {any} THREE Three.js namespace.
     * @param {number} inner Authored hole radius.
     * @param {number} outer Authored annular land radius.
     * @param {number} segments Same angular sampling as the copper cutout.
     * @returns {any} Reusable indexed geometry at the covered track level.
     */
    static build(THREE, inner, outer, segments) {
        const width = outer - inner
        const rise = Math.min(Stack.viaLip, width * 0.095)
        const span = Math.min(width, 5)
        // Radius, height from trace and outward normal angle in radians.
        const section = [
            [inner, -Stack.track, -Math.PI / 2],
            [inner, -0.36, -1.32],
            [inner + 0.07 * span, 0.35 * rise, -0.58],
            [inner + 0.24 * span, rise, 0],
            [inner + 0.71 * span, 0.22 * rise, 0.09],
            [outer, 0, 0],
            [outer, 0, 0.86],
            [outer, Stack.mask - Stack.track, Math.PI / 2]
        ]
        const geometry = this.#revolve(THREE, section, segments)
        // The support rasterizer needs only the envelope of each mask ring.
        geometry.userData.scene3dViaProfile = { inner, outer, rise }
        return geometry
    }

    /** Revolve a radial section with explicit normals and a closed angular seam. */
    static #revolve(THREE, section, segments) {
        const stride = section.length
        const positions = []
        const normals = []
        const indices = []
        for (let i = 0; i < segments; ++i) {
            const angle = (2 * Math.PI * i) / segments
            const x = Math.cos(angle),
                y = Math.sin(angle)
            for (const [r, z, slope] of section) {
                positions.push(r * x, r * y, z)
                normals.push(
                    x * Math.sin(slope),
                    y * Math.sin(slope),
                    Math.cos(slope)
                )
            }
            const a = i * stride
            const b = ((i + 1) % segments) * stride
            for (let j = 0; j + 1 < stride; ++j) {
                // Coincident profile points mark a sharp change of normal.
                if (
                    section[j][0] === section[j + 1][0] &&
                    section[j][1] === section[j + 1][1]
                )
                    continue
                const u = a + j,
                    v = b + j
                indices.push(u, u + 1, v, v, u + 1, v + 1)
            }
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(positions, 3)
        )
        geometry.setAttribute(
            'normal',
            new THREE.Float32BufferAttribute(normals, 3)
        )
        geometry.setIndex(indices)
        return geometry
    }
}
