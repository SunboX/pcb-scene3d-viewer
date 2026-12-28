/** Conservative two-sided scan conversion in board coordinates. */
export class PcbScene3dSurfaceRaster {
    #width
    #height
    #scale
    #left
    #bottom
    #surface

    /** Store top and bottom as consecutive planes of one byte per cell. */
    constructor(width, height, scale, left, bottom, surface) {
        this.#width = width
        this.#height = height
        this.#scale = scale
        this.#left = left
        this.#bottom = bottom
        this.#surface = surface
    }

    /**
     * Remain in board coordinates. A camera preset may already have turned
     * the entire assembly. Include both geometries of reversible font sheets.
     */
    static *parts(THREE, root, name, parent = new THREE.Matrix4()) {
        for (const node of root?.children || []) {
            if (node.matrixAutoUpdate) node.updateMatrix()
            const matrix = new THREE.Matrix4().multiplyMatrices(
                parent,
                node.matrix
            )
            if (
                node.isMesh &&
                (!name || node.name === name) &&
                node.geometry?.attributes?.position
            ) {
                if (node.isInstancedMesh) {
                    const local = new THREE.Matrix4()
                    for (let i = 0; i < node.count; i++) {
                        node.getMatrixAt(i, local)
                        yield {
                            node,
                            geometry: node.geometry,
                            matrix: local.premultiply(matrix)
                        }
                    }
                } else {
                    const variants =
                        node.userData?.scene3dViewCompensationGeometries
                    const geometries = variants
                        ? Object.values(variants)
                        : [node.geometry]
                    for (const geometry of geometries)
                        yield { geometry, matrix, node }
                }
            }
            if (node.children.length)
                yield* this.parts(THREE, node, name, matrix)
        }
    }

    /** Project local vertices into scan coordinates, keeping signed Z. */
    project(geometry, matrix) {
        const p = geometry.attributes.position
        const m = matrix.elements
        const xyz = new Float32Array(p.count * 3)
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i),
                y = p.getY(i),
                z = p.getZ(i)
            xyz[i * 3] =
                (m[0] * x + m[4] * y + m[8] * z + m[12]) * this.#scale -
                this.#left
            xyz[i * 3 + 1] =
                (m[1] * x + m[5] * y + m[9] * z + m[13]) * this.#scale -
                this.#bottom
            xyz[i * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14]
        }
        return xyz
    }

    /**
     * Split a triangle into two fans around its middle row. Bounds at
     * both ends of each scan band include every partially covered cell.
     */
    cover(offset, height, ax, ay, bx, by, cx, cy) {
        if (ay > by) {
            ;[ax, bx] = [bx, ax]
            ;[ay, by] = [by, ay]
        }
        if (by > cy) {
            ;[bx, cx] = [cx, bx]
            ;[by, cy] = [cy, by]
        }
        if (ay > by) {
            ;[ax, bx] = [bx, ax]
            ;[ay, by] = [by, ay]
        }
        if (cy <= ay || cy < 0 || ay >= this.#height) return
        const mx = ax + ((cx - ax) * (by - ay)) / (cy - ay)
        const l = Math.min(bx, mx),
            r = Math.max(bx, mx)
        this.#fan(offset, height, ay, ax, ax, by, l, r)
        this.#fan(offset, height, by, l, r, cy, cx, cx)
    }

    /** Rasterize one trapezoid clipped to the grid. */
    #fan(offset, height, y0, l0, r0, y1, l1, r1) {
        if (y1 <= y0) return
        const dl = (l1 - l0) / (y1 - y0),
            dr = (r1 - r0) / (y1 - y0)
        const last = Math.min(this.#height - 1, Math.floor(y1))
        for (let y = Math.max(0, Math.floor(y0)); y <= last; y++) {
            const start = Math.max(y, y0) - y0,
                end = Math.min(y + 1, y1) - y0
            const left = Math.max(
                0,
                Math.floor(l0 + dl * (dl < 0 ? end : start))
            )
            const right = Math.min(
                this.#width - 1,
                Math.floor(r0 + dr * (dr < 0 ? start : end))
            )
            const row = offset + y * this.#width
            for (let i = row + left; i <= row + right; i++) {
                if (this.#surface[i] < height) this.#surface[i] = height
            }
        }
    }
}
