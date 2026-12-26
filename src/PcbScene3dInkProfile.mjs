/**
 * A shallow bead of cured ink. The same section runs across a straight
 * stroke, around a bend and down the rounded end of a letter. All heights
 * are local to the outward face, before the group turns over for the back.
 */
export class PcbScene3dInkProfile {
    /** Physical width variation in board coordinates, independent of batches. */
    static #noise(x, y) {
        return (
            0.46 * Math.sin(0.76 * x + 0.32 * y + 1.3 * Math.sin(0.95 * y)) +
            0.31 * Math.sin(1.47 * y - 0.61 * x) +
            0.23 * Math.sin(2.27 * x + 1.85 * y)
        )
    }

    /**
     * From the stroke center to the raised shoulder and down to the edge.
     * Stay within the nominal artwork. Even a hairline must keep its center.
     */
    static #section(x, y, ex, ey, z, r) {
        const d = this.#noise(ex, ey)
        const width = 1 - Math.min(0.079, 0.28 / r) * (0.55 + 0.45 * d)
        const height = Math.min(0.78, 0.32 * r)
        const shoulder = width * (0.78 + d * 0.035)
        return [
            [x, y, z + height * (1 + 0.065 * this.#noise(x, y))],
            [
                x + (ex - x) * shoulder,
                y + (ey - y) * shoulder,
                z + height * (0.71 + 0.065 * d)
            ],
            [x + (ex - x) * width, y + (ey - y) * width, z + height * 0.055]
        ]
    }

    /** Give every triangle the same outward winding, including mirrored arcs. */
    static #triangle(out, a, b, c) {
        const area =
            (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if (area > 0) out.appendTriangle(...a, ...b, ...c)
        if (area < 0) out.appendTriangle(...a, ...c, ...b)
    }

    /** Join adjacent half-sections. A cap shares a single center point. */
    static #join(out, a, b) {
        for (let i = 0; i < 2; i++) {
            this.#triangle(out, a[i], b[i], b[i + 1])
            this.#triangle(out, a[i], b[i + 1], a[i + 1])
        }
    }

    /** Sample long lines at a bounded pitch so their edges vary along the run. */
    static straight(out, z, start, end, nx, ny, r) {
        const dx = end.x - start.x,
            dy = end.y - start.y
        const steps = Math.min(
            80,
            Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(8, 2.6 * r)))
        )
        for (const sign of [-1, 1]) {
            let last
            for (let i = 0; i <= steps; i++) {
                const x = start.x + (dx * i) / steps,
                    y = start.y + (dy * i) / steps
                const section = this.#section(
                    x,
                    y,
                    x + sign * nx,
                    y + sign * ny,
                    z,
                    r
                )
                if (last) this.#join(out, last, section)
                last = section
            }
        }
    }

    /** A circular sector of a dot, line cap or exposed corner. */
    static cap(out, z, x, y, ax, ay, bx, by, r) {
        this.#join(
            out,
            this.#section(x, y, ax, ay, z, r),
            this.#section(x, y, bx, by, z, r)
        )
    }

    /** Segment of a raised arc between successive outer and inner radii. */
    static band(out, z, ax, ay, bx, by, cx, cy, dx, dy, r) {
        const x = (ax + dx) / 2,
            y = (ay + dy) / 2,
            u = (bx + cx) / 2,
            v = (by + cy) / 2
        this.#join(
            out,
            this.#section(x, y, ax, ay, z, r),
            this.#section(u, v, bx, by, z, r)
        )
        this.#join(
            out,
            this.#section(x, y, dx, dy, z, r),
            this.#section(u, v, cx, cy, z, r)
        )
    }

    /**
     * Join shared vertices after the normal drill and pad clipping pass.
     * This keeps the highlights smooth on a round cap and reduces GPU memory.
     * Hash collisions may leave separate vertices but must never weld gaps.
     * @param {any} THREE Three.js namespace.
     * @param {Float32Array} points Clipped triangles, positive local Z.
     * @returns {any} Indexed surface with smooth normals.
     */
    static geometry(THREE, points) {
        const cache = new Map()
        const vertices = []
        const indices = []
        for (let i = 0; i < points.length; i += 3) {
            const x = points[i],
                y = points[i + 1],
                z = points[i + 2]
            const key = x + 8192 * y + 67108864 * z
            let id = cache.get(key)
            if (
                id === undefined ||
                vertices[3 * id] !== x ||
                vertices[3 * id + 1] !== y ||
                vertices[3 * id + 2] !== z
            ) {
                id = vertices.length / 3
                cache.set(key, id)
                vertices.push(x, y, z)
            }
            indices.push(id)
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(vertices, 3)
        )
        geometry.setIndex(indices)
        geometry.computeVertexNormals()
        return geometry
    }
}
