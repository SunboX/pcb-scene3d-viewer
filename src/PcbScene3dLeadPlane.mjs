/**
 * Rest a rigid package on its actual support plane. Seating by the lowest
 * point alone can leave a whole row of contacts suspended in air.
 */
export class PcbScene3dLeadPlane {
    static #reach = 6
    static #maxSlope = Math.tan((2 * Math.PI) / 180)

    /**
     * Rotate the placement about its feet before generating solder. Never
     * modify a shared mesh or the model's own adjustment frame.
     */
    static seat(THREE, root, pads, owner, side, face) {
        const sign = side === 'bottom' ? -1 : 1
        root.updateWorldMatrix(true, true)
        const inverse = root.parent.matrixWorld.clone().invert()
        const feet = new Map()
        const low = []
        root.traverse((mesh) => {
            if (
                !mesh.isMesh ||
                !mesh.geometry?.attributes?.position ||
                !mesh.visible
            )
                return
            const matrix = new THREE.Matrix4().multiplyMatrices(
                inverse,
                mesh.matrixWorld
            )
            this.#collect(THREE, mesh.geometry, matrix, {
                pads,
                owner,
                side,
                face,
                sign,
                feet,
                low
            })
        })
        if (feet.size < 3) return
        const contacts = [...feet.values()]
        const heights = contacts.map(({ z }) => z)
        if (Math.max(...heights) - Math.min(...heights) < 0.05) return
        // At a tilt it is the lowest edge, not the midpoint, that touches.
        // Re-evaluate the support points after estimating the pitch.
        let points = contacts.map(({ points }) => points[0])
        let fit
        for (let i = 0; i < 4; i++) {
            fit = this.#fit(points)
            if (!fit || Math.hypot(fit.a, fit.b) > this.#maxSlope) return
            points = contacts.map(({ points }) =>
                points.reduce((p, q) =>
                    fit.distance(q) < fit.distance(p) ? q : p
                )
            )
        }
        const residuals = points.map(fit.distance)
        const min = Math.min(...residuals)
        // Reject inconsistent feet, asymmetric standoffs and fits that
        // would drive another part of the package into the board.
        if (
            Math.max(...residuals) - min > 0.08 ||
            low.some((p) => fit.distance(p) - min < -0.35)
        )
            return
        const { x, y, z, a, b } = fit
        const target = new THREE.Vector3(x, y, sign * face)
        const center = target.clone()
        center.z += sign * (z + min)
        const rotation = new THREE.Quaternion().setFromUnitVectors(
            new THREE.Vector3(-a, -b, sign).normalize(),
            new THREE.Vector3(0, 0, sign)
        )
        root.position.sub(center).applyQuaternion(rotation).add(target)
        root.quaternion.premultiply(rotation)
    }

    /** Gather only horizontal terminal undersides overlapping the owner's pads. */
    static #collect(THREE, geometry, matrix, context) {
        const { pads, owner, side, face, sign, feet, low } = context
        const box = new THREE.Box3()
        const vertices = [
            new THREE.Vector3(),
            new THREE.Vector3(),
            new THREE.Vector3()
        ]
        const p = geometry.attributes.position
        const idx = geometry.index?.array
        const orientation = sign * Math.sign(matrix.determinant())
        const count = idx?.length ?? p.count
        for (let i = 0; i + 2 < count; i += 3) {
            for (let k = 0; k < 3; k++) {
                const v = vertices[k]
                    .fromBufferAttribute(p, idx ? idx[i + k] : i + k)
                    .applyMatrix4(matrix)
                v.z = sign * v.z - face
                if (v.z <= this.#reach) low.push(v.clone())
            }
            const [a, b, c] = vertices
            if (
                a.z > this.#reach ||
                Math.abs(a.z - b.z) > 0.001 ||
                Math.abs(a.z - c.z) > 0.001
            )
                continue
            const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
            if (orientation * area >= -0.001) continue
            const land = pads.match(box.setFromPoints(vertices), side)
            if (!land || land.pad.componentIndex !== owner || land.drill)
                continue
            const z = a.z + face - land.z
            if (!feet.has(land) || feet.get(land).z > z + 0.001)
                feet.set(land, { z, points: [] })
            const foot = feet.get(land)
            if (z > foot.z + 0.001) continue
            // A bent heel often extends past the end of the land. Constrain
            // the support to the copper directly under the horizontal foot.
            for (const v of vertices) {
                const dx = v.x - land.x,
                    dy = v.y - land.y
                const u = this.#clamp(
                    dx * land.c + dy * land.s,
                    land.spec.width
                )
                const w = this.#clamp(
                    dy * land.c - dx * land.s,
                    land.spec.height
                )
                foot.points.push({
                    x: land.x + land.c * u - land.s * w,
                    y: land.y + land.s * u + land.c * w,
                    z
                })
            }
        }
    }

    /** Limit a pad-local coordinate to the contact span. */
    static #clamp(x, span) {
        return Math.max(-span / 2, Math.min(span / 2, x))
    }

    /** Least squares plane in the local board frame, one vote per land. */
    static #fit(points) {
        let x = 0,
            y = 0,
            z = 0
        for (const p of points) {
            x += p.x
            y += p.y
            z += p.z
        }
        x /= points.length
        y /= points.length
        z /= points.length
        let xx = 0,
            yy = 0,
            xy = 0,
            xz = 0,
            yz = 0
        for (const p of points) {
            const u = p.x - x,
                v = p.y - y
            xx += u * u
            yy += v * v
            xy += u * v
            xz += u * (p.z - z)
            yz += v * (p.z - z)
        }
        const det = xx * yy - xy * xy
        if (!(det > 1e-8 * (xx + yy) ** 2)) return null
        const a = (xz * yy - yz * xy) / det
        const b = (yz * xx - xz * xy) / det
        return {
            x,
            y,
            z,
            a,
            b,
            distance: (p) => p.z - z - a * (p.x - x) - b * (p.y - y)
        }
    }
}
