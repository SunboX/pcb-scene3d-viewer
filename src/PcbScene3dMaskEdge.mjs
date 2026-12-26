import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbScene3dContourIndex } from './PcbScene3dContourIndex.mjs'
import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'
import { PcbScene3dPolygonOverlap } from './PcbScene3dPolygonOverlap.mjs'
import { PcbScene3dSurfaceStack } from './PcbScene3dSurfaceStack.mjs'

/** A tapered, shaded film in the recess beside the copper, in the viewer only. */
export class PcbScene3dMaskEdge {
    // Inward distance, remaining film, diffuse light reaching the recess.
    // A wide, intentional mask window must still show the substrate.
    static #reach = 5
    static #section = [
        [0, 1, 1],
        [0.24, 0.94, 0.82],
        [0.62, 0.55, 0.46],
        [0.9, 0.22, 0.23],
        [1, 0.15, 0.14]
    ]

    /**
     * Batch both straight and curved edges into one indexed strip per face.
     * Authoring apertures and copper cutouts keep their original dimensions.
     */
    static build(THREE, shapes, openings, material, sign) {
        const clearances = openings.filter(({ clearance }) => clearance > 0)
        if (!clearances.length) return null
        const batch = { positions: [], colors: [], indices: [] }
        for (const shape of shapes) {
            const contour = PcbScene3dContourIndex.of(shape.getPoints(8))
            const holes = shape.holes.map((hole) => hole.getPoints(8))
            const polygons = clearances
                .map(({ points }) => points)
                .concat(holes)
            const near = PcbScene3dPolygonOverlap.createNeighborFinder(polygons)
            for (const [i, { points, clearance }] of clearances.entries()) {
                const loop = PcbAssemblyMeshUtils.cleanLoop(
                    points.map(({ x, y }) => [x, y])
                )
                if (
                    loop.length < 3 ||
                    !loop.every(([x, y]) => contour.containsPoint(x, y))
                )
                    continue
                const inset = Math.min(this.#reach, clearance)
                const [[inner]] = PcbScene3dPadOutline.inset([[loop]], inset)
                const inside = PcbScene3dContourIndex.of(
                    inner.map(([x, y]) => ({ x, y }))
                )
                // A drill inside the land is fine. Never extend the film
                // across a drill, milled slot or routed edge of the board.
                if (
                    near(i).some(
                        (j) =>
                            j >= clearances.length &&
                            !polygons[j].every(({ x, y }) =>
                                inside.containsPoint(x, y)
                            ) &&
                            PcbScene3dPolygonOverlap.overlap(
                                points,
                                polygons[j]
                            )
                    )
                )
                    continue
                this.#append(batch, loop, inner, sign)
            }
        }
        if (!batch.indices.length) return null
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(batch.positions, 3)
        )
        geometry.setAttribute(
            'color',
            new THREE.Float32BufferAttribute(batch.colors, 3)
        )
        geometry.setIndex(batch.indices)
        geometry.computeVertexNormals()
        const film = material.clone()
        film.side = THREE.DoubleSide
        film.vertexColors = true
        film.roughness = 0.46
        const mesh = new THREE.Mesh(geometry, film)
        mesh.name = 'solder-mask-taper'
        return mesh
    }

    /** Reject inward offsets that fold back at narrow or concave corners. */
    static #append({ positions, colors, indices }, loop, inner, sign) {
        const stride = this.#section.length
        const first = positions.length / 3
        let winding
        for (let i = 0; i < loop.length; i++) {
            const j = (i + 1) % loop.length
            const [x, y] = loop[i],
                [u, v] = loop[j]
            const [a, b] = inner[i],
                [c, d] = inner[j]
            const cross = (u - x) * (b - y) - (v - y) * (a - x)
            const far = (c - a) * (d - v) - (d - b) * (c - u)
            winding ??= Math.sign(cross)
            if (!(winding * cross > 0 && winding * far > 0)) return
        }
        for (let i = 0; i < loop.length; i++) {
            const [x, y] = loop[i],
                [a, b] = inner[i]
            const u = first + i * stride,
                v = first + ((i + 1) % loop.length) * stride
            for (const [t, h, light] of this.#section) {
                positions.push(
                    x + (a - x) * t,
                    y + (b - y) * t,
                    sign * h * PcbScene3dSurfaceStack.mask
                )
                colors.push(light, light, light)
            }
            for (let k = 0; k < stride - 1; k++) {
                const p = (winding === sign ? u : v) + k
                const q = (winding === sign ? v : u) + k
                indices.push(p, q, p + 1, p + 1, q, q + 1)
            }
        }
    }
}
