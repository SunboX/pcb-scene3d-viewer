import { PcbScene3dFrameBudget } from './PcbScene3dFrameBudget.mjs'
import { PcbScene3dSurfaceStack as Stack } from './PcbScene3dSurfaceStack.mjs'

/**
 * Rest the print on the actual outer faces after both deferred jobs finish.
 * A temporary, conservative height field avoids raycasts per ink vertex.
 * The two sides never share a cell. Heights are rounded up to 0.01 mil.
 */
export class PcbScene3dInkSupport {
    #width
    #height
    #face
    #scale
    #left
    #bottom
    #surface
    #ink

    /** Bound temporary storage even for large panels or outlying graphics. */
    constructor(bounds, face) {
        const w = bounds.max.x - bounds.min.x
        const h = bounds.max.y - bounds.min.y
        this.#face = face
        this.#scale =
            1 /
            Math.max(1.5, Math.sqrt((w * h) / 7500000), w / 32768, h / 32768)
        this.#left = bounds.min.x * this.#scale - 2
        this.#bottom = bounds.min.y * this.#scale - 2
        this.#width = Math.ceil(w * this.#scale) + 5
        this.#height = Math.ceil(h * this.#scale) + 5
        this.#surface = new Uint8Array(2 * this.#width * this.#height)
        this.#ink = new Uint8Array(this.#surface.length)
    }

    /**
     * The separate copper build excludes joints, housings and pins. Layer
     * visibility is a viewing preference, independent of the printed shape.
     * @param {any} THREE Three.js namespace.
     * @param {Map} groups Scene groups in common board coordinates.
     * @param {any} copper Generated metal group only.
     * @param {object} board Substrate metadata.
     * @param {Function} active Runtime lifetime guard.
     */
    static async fit(THREE, groups, copper, board, active = () => true) {
        const ink = groups.get('silkscreen')
        if (!ink?.children.length || !THREE.Matrix4 || !THREE.Box3) return
        const parts = [...this.#parts(THREE, ink)]
        if (!parts.length) return
        const box = new THREE.Box3()
        for (const { geometry, matrix } of parts) {
            if (!geometry.boundingBox) geometry.computeBoundingBox()
            box.union(geometry.boundingBox.clone().applyMatrix4(matrix))
        }
        if (
            box.isEmpty() ||
            !Number.isFinite(box.max.x + box.max.y + box.min.x + box.min.y)
        )
            return
        const field = new this(box, board.thicknessMil / 2)
        const budget = new PcbScene3dFrameBudget()
        for (const layer of [
            groups.get('board'),
            copper,
            groups.get('paste')
        ]) {
            for (const part of this.#parts(THREE, layer)) {
                if (!active()) return
                field.#sample(part, false)
                await budget.pause()
            }
        }
        // One result per XY cell, also across split meshes and seams.
        for (const part of parts) {
            if (!active()) return
            field.#sample(part, true)
            await budget.pause()
        }
        for (const part of parts) {
            if (!active()) return
            field.#seat(part)
            await budget.pause()
        }
    }

    /**
     * Remain in board coordinates. A camera preset may already have turned
     * the entire assembly. Include both geometries of reversible font sheets.
     */
    static *#parts(THREE, root, parent = new THREE.Matrix4()) {
        for (const node of root?.children || []) {
            if (node.matrixAutoUpdate) node.updateMatrix()
            const matrix = new THREE.Matrix4().multiplyMatrices(
                parent,
                node.matrix
            )
            if (node.isMesh && node.geometry?.attributes?.position) {
                if (node.isInstancedMesh) {
                    const local = new THREE.Matrix4()
                    for (let i = 0; i < node.count; i++) {
                        node.getMatrixAt(i, local)
                        yield {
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
                        yield { geometry, matrix }
                }
            }
            if (node.children.length) yield* this.#parts(THREE, node, matrix)
        }
    }

    /**
     * Sample one annulus in the board plane. The conservative cell radius
     * includes the polygonal approximation of the bore. This avoids
     * reprojecting hundreds of triangles per instance on dense boards.
     */
    #ring({ inner, outer, rise }, matrix) {
        const m = matrix.elements
        const x = m[12] * this.#scale - this.#left
        const y = m[13] * this.#scale - this.#bottom
        const offset = m[14] < 0 ? this.#width * this.#height : 0
        const height = Math.abs(m[14]) - this.#face
        const high = Math.ceil(100 * (height + rise))
        const flat = Math.ceil(100 * height)
        const margin = Math.SQRT1_2 + 0.1 * this.#scale
        const low = Math.max(0, inner * this.#scale - margin) ** 2
        const r = outer * this.#scale + margin
        const shoulder = ((inner + 5) * this.#scale + margin) ** 2
        const x0 = Math.max(0, Math.floor(x - r))
        const x1 = Math.min(this.#width - 1, Math.floor(x + r))
        const y0 = Math.max(0, Math.floor(y - r))
        const y1 = Math.min(this.#height - 1, Math.floor(y + r))
        for (let j = y0; j <= y1; j++) {
            const row = offset + j * this.#width
            const dy = (y - j - 0.5) ** 2
            for (let i = x0; i <= x1; i++) {
                const d = dy + (x - i - 0.5) ** 2
                if (d < low || d > r * r) continue
                const h = d <= shoulder ? high : flat
                if (this.#surface[row + i] < h) this.#surface[row + i] = h
            }
        }
    }

    /** Project local vertices into scan coordinates, keeping signed Z. */
    #project(geometry, matrix) {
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

    /** Cover even a trace narrower than one cell or crossing between vertices. */
    #sample({ geometry, matrix }, printing) {
        if (!printing && geometry.userData?.scene3dDrillInterior) return
        const ring = geometry.userData?.scene3dViaProfile
        if (!printing && ring) return this.#ring(ring, matrix)
        const v = this.#project(geometry, matrix)
        const index = geometry.index?.array
        const count = index?.length ?? v.length / 3
        for (let i = 0; i + 2 < count; i += 3) {
            const a = 3 * (index ? index[i] : i)
            const b = 3 * (index ? index[i + 1] : i + 1)
            const c = 3 * (index ? index[i + 2] : i + 2)
            const z = v[a + 2]
            const offset = z < 0 ? this.#width * this.#height : 0
            if (printing) {
                this.#support(
                    offset,
                    v[a],
                    v[a + 1],
                    v[b],
                    v[b + 1],
                    v[c],
                    v[c + 1]
                )
            } else {
                // Include sloping mask edges at their highest corner.
                // Triangles through the board or in its core add no support.
                const direction = z < 0 ? -1 : 1
                const zb = direction * v[b + 2],
                    zc = direction * v[c + 2]
                if (Math.min(Math.abs(z), zb, zc) <= this.#face) continue
                const h = Math.min(
                    255,
                    Math.ceil(
                        (Math.max(Math.abs(z), zb, zc) - this.#face) * 100
                    )
                )
                this.#cover(
                    offset,
                    h,
                    v[a],
                    v[a + 1],
                    v[b],
                    v[b + 1],
                    v[c],
                    v[c + 1]
                )
            }
        }
    }

    /**
     * Split a triangle into two fans around its middle row. Bounds at
     * both ends of each scan band include every partially covered cell.
     */
    #cover(offset, height, ax, ay, bx, by, cx, cy) {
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

    /** Rasterize one trapezoid clipped to the printed area. */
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

    /**
     * Lift all three corners over the highest feature crossed by the triangle.
     * The small sections on either side then form ramps down to the next face.
     */
    #support(offset, ax, ay, bx, by, cx, cy) {
        const left = Math.floor(Math.min(ax, bx, cx)),
            right = Math.floor(Math.max(ax, bx, cx))
        const first = Math.floor(Math.min(ay, by, cy)),
            last = Math.floor(Math.max(ay, by, cy))
        let height = 0
        for (let y = first; y <= last; y++) {
            const row = offset + y * this.#width
            for (let i = row + left; i <= row + right; i++) {
                height = Math.max(height, this.#surface[i])
            }
        }
        this.#mark(offset, ax, ay, height)
        this.#mark(offset, bx, by, height)
        this.#mark(offset, cx, cy, height)
    }

    /** Give neighboring sections a common support, including unindexed faces. */
    #mark(offset, x, y, h) {
        const i = offset + Math.floor(y) * this.#width + Math.floor(x)
        this.#ink[i] = Math.max(this.#ink[i], h)
    }

    /** Preserve each stroke's own crown and edge height when lowering it. */
    #seat({ geometry, matrix }) {
        const v = this.#project(geometry, matrix)
        const p = geometry.attributes.position
        const dz = matrix.elements[10]
        if (Math.abs(dz) < 1e-6) return
        let min = 255,
            max = 0
        for (let i = 0; i < p.count; i++) {
            const sign = v[i * 3 + 2] < 0 ? -1 : 1
            const row = Math.floor(v[i * 3 + 1]) + (sign < 0 ? this.#height : 0)
            const h = this.#ink[row * this.#width + Math.floor(v[i * 3])]
            min = Math.min(min, h)
            max = Math.max(max, h)
            const delta = h / 100 + Stack.inkClearance - Stack.inkPlane
            p.setZ(i, p.getZ(i) + (sign * delta) / dz)
        }
        p.needsUpdate = true
        if (max > min) geometry.computeVertexNormals()
        geometry.boundingBox = null
        geometry.boundingSphere = null
    }
}
