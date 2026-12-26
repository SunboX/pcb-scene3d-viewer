/** Gives clipped silkscreen fills a rolled ink edge in the local +Z direction. */
export class PcbScene3dInkFill {
    // Inward distance, height (fractions of the shoulder), and its slope.
    static #RIM = [
        [0, 0, 5],
        [0.09, 0.36, 2.5],
        [0.32, 0.72, 0.85]
    ]

    /**
     * Keep the original triangulation as the top of the ink. Its exposed
     * edges identify the perimeter and holes, including cuts made after the
     * shape was built. Work depends on edge count, never the area of a fill.
     * @param {any} THREE Three.js namespace.
     * @param {any} mesh Detached flat fill with a unique geometry.
     */
    static apply(THREE, mesh) {
        const source = mesh.geometry
        const position = source?.attributes?.position
        if (!position?.count || !source.isBufferGeometry) return

        // Dense clipping can leave T-junctions or tiny pieces below the
        // width of a shoulder. Keep those triangles as a thin film.
        const count = source.index?.count ?? position.count
        const face =
            count % 3 === 0 && count <= 48000 && this.#face(source, count)
        if (face) {
            for (let width = 2.4; width >= 0.075; width *= 0.5) {
                const geometry = this.#raise(THREE, face, width)
                if (geometry) {
                    mesh.geometry = geometry
                    return
                }
            }
        }
        source.translate(0, 0, 0.48)
        if (!source.attributes.normal) source.computeVertexNormals()
    }

    /**
     * Cancel paired edges. The remaining directed edges keep ink on
     * their left, so the same inset also moves away from hole centers.
     * @param {any} geometry Triangles of the clipped fill.
     * @param {number} count Number of index entries or unindexed vertices.
     * @returns {object|null} One point per XY pair and its boundary neighbors.
     */
    static #face(geometry, count) {
        const {
            index,
            attributes: { position }
        } = geometry
        const vertices = new Map()
        const points = []
        const edges = new Map()
        const triangles = []
        for (let i = 0; i < count; i++) {
            const vertex = index ? index.getX(i) : i
            const x = position.getX(vertex),
                y = position.getY(vertex)
            const key = x + ',' + y
            if (!vertices.has(key)) {
                vertices.set(key, points.length)
                points.push({ x, y })
            }
            triangles.push(vertices.get(key))
        }
        const n = points.length
        for (let i = 0; i < triangles.length; i += 3) {
            for (let j = 0; j < 3; j++) {
                const a = triangles[i + j],
                    b = triangles[i + ((j + 1) % 3)]
                if (edges.delete(b * n + a)) continue
                if (edges.has(a * n + b)) return null
                edges.set(a * n + b, [a, b])
            }
        }
        if (!edges.size) return null
        for (const [a, b] of edges.values()) {
            if (points[a].next != null || points[b].prev != null) return null
            points[a].next = b
            points[b].prev = a
        }
        for (const p of points) {
            if (p.next == null) continue
            const before = points[p.prev],
                after = points[p.next]
            if (!before) return null
            const u = Math.hypot(p.x - before.x, p.y - before.y)
            const v = Math.hypot(after.x - p.x, after.y - p.y)
            if (!(u > 0 && v > 0)) return null
            const dx = (before.y - p.y) / u + (p.y - after.y) / v
            const dy = (p.x - before.x) / u + (after.x - p.x) / v
            const length = Math.hypot(dx, dy)
            if (length < 1e-6) return null
            // Limit miters at acute corners.
            const scale = Math.min(2, 2 / length)
            p.nx = dx / length
            p.ny = dy / length
            p.dx = p.nx * scale
            p.dy = p.ny * scale
        }
        return { points, edges, triangles }
    }

    /**
     * Form the raised face and connect the edge rings. Use the same
     * slope at both ends of a long edge, independent of triangulation.
     * @param {any} THREE Three.js namespace.
     * @param {object} face Indexed face with inward corner bisectors.
     * @param {number} width Width of the shoulder in mils.
     * @returns {any|null} Raised geometry, or null if the inset folded.
     */
    static #raise(THREE, { points, edges, triangles }, width) {
        const rise = Math.min(0.65, width * 0.52)
        const positions = [],
            normals = []
        const indices = triangles.slice()
        for (const point of points) {
            const { x, y, dx = 0, dy = 0 } = point
            positions.push(x + width * dx, y + width * dy, 0.1 + rise)
            normals.push(0, 0, 1)
        }
        for (const [a] of edges.values()) {
            const p = points[a]
            p.ring = positions.length / 3
            for (const [inset, level, slope] of this.#RIM) {
                const delta = width * inset
                positions.push(
                    p.x + p.dx * delta,
                    p.y + p.dy * delta,
                    0.1 + rise * level
                )
                const tilt = (-slope * rise) / width
                const unit = 1 / Math.hypot(tilt, 1)
                normals.push(tilt * p.nx * unit, tilt * p.ny * unit, unit)
            }
        }
        for (const [a, b] of edges.values()) {
            let u = points[a].ring,
                v = points[b].ring
            for (let i = 1; i <= this.#RIM.length; i++) {
                const x = i === this.#RIM.length ? a : u + 1
                const y = i === this.#RIM.length ? b : v + 1
                indices.push(u, v, y, u, y, x)
                u = x
                v = y
            }
        }
        // Check the final float coordinates, including the rim itself.
        // A folded triangle would reach across a notch or a thin bridge.
        const xyz = new THREE.Float32BufferAttribute(positions, 3)
        for (let i = 0; i < indices.length; i += 3) {
            const a = indices[i],
                b = indices[i + 1],
                c = indices[i + 2]
            const x = xyz.getX(a),
                y = xyz.getY(a)
            if (
                !(
                    (xyz.getX(b) - x) * (xyz.getY(c) - y) >
                    (xyz.getX(c) - x) * (xyz.getY(b) - y)
                )
            )
                return null
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', xyz)
        geometry.setAttribute(
            'normal',
            new THREE.Float32BufferAttribute(normals, 3)
        )
        geometry.setIndex(indices)
        return geometry
    }
}
