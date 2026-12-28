import { PcbScene3dSurfaceRaster } from './PcbScene3dSurfaceRaster.mjs'

/** Project separately colored, mask-covered pour faces onto a shared coverage map. */
export class PcbScene3dLaminatePours {
    /**
     * The two face maps are stacked vertically. Only coverage is stored, so
     * editing either material does not invalidate the texture or geometry.
     */
    static create(THREE, boards, copper) {
        if (!THREE.DataTexture || !THREE.Box3 || !THREE.Matrix4) return
        const areas = [
            ...PcbScene3dSurfaceRaster.parts(
                THREE,
                copper,
                'mask-covered-copper-fills'
            )
        ]
        if (!areas.length) return
        const bounds = new THREE.Box3()
        for (const { geometry } of boards) {
            if (!geometry.boundingBox) geometry.computeBoundingBox()
            bounds.union(geometry.boundingBox)
        }
        const w = bounds.max.x - bounds.min.x
        const h = bounds.max.y - bounds.min.y
        if (!(w > 0 && h > 0 && Number.isFinite(w + h))) return
        // At most 2 MiB for all contours. Padding keeps the two faces apart.
        const scale = 1 / Math.max(3, w / 1020, h / 1020)
        const width = Math.ceil(w * scale) + 4
        const height = Math.ceil(h * scale) + 4
        const left = bounds.min.x * scale - 2
        const bottom = bounds.min.y * scale - 2
        const pixels = new Uint8Array(2 * width * height)
        const raster = new PcbScene3dSurfaceRaster(
            width,
            height,
            scale,
            left,
            bottom,
            pixels
        )
        const colors = []
        for (const { geometry, matrix, node } of areas) {
            const v = raster.project(geometry, matrix)
            const index = geometry.index?.array
            const count = index?.length ?? v.length / 3
            for (let i = 0; i + 2 < count; i += 3) {
                const a = 3 * (index ? index[i] : i)
                const b = 3 * (index ? index[i + 1] : i + 1)
                const c = 3 * (index ? index[i + 2] : i + 2)
                const side = v[a + 2] < 0 ? 1 : 0
                colors[side] = node.material.color
                raster.cover(
                    side * width * height,
                    255,
                    v[a],
                    v[a + 1],
                    v[b],
                    v[b + 1],
                    v[c],
                    v[c + 1]
                )
            }
        }
        const texture = new THREE.DataTexture(
            pixels,
            width,
            2 * height,
            THREE.RedFormat
        )
        texture.magFilter = texture.minFilter = THREE.LinearFilter
        texture.needsUpdate = true
        const transform = new THREE.Vector4(
            scale / width,
            scale / (2 * height),
            -left / width,
            -bottom / (2 * height)
        )
        return { texture, transform, colors }
    }
}
