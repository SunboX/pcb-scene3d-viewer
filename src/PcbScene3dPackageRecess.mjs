/**
 * A moulded orientation dot sometimes inherits the lead material, even in
 * the same draw range. Change only the ranges of a recessed, closed pocket.
 */
export class PcbScene3dPackageRecess {
    static #cache = new WeakMap()

    /**
     * Classify after placement so the outward direction is known. STEP axes
     * need not agree with the board axes. A small seating tilt is harmless.
     * @param {any} THREE Three.js namespace.
     * @param {any} mesh Faceted package with per-face materials.
     * @param {any} matrix Model to board transform.
     * @param {boolean} bottom Mounted on the lower face.
     */
    static apply(THREE, mesh, matrix, bottom) {
        const { geometry, material } = mesh
        if (
            !Array.isArray(material) ||
            !geometry.groups?.length ||
            geometry.attributes.color ||
            geometry.isInstancedBufferGeometry
        )
            return
        const kinds = material.map(this.#kind)
        if (!kinds.includes('case') || !kinds.includes('silver')) return
        const m = matrix.elements
        const up = [m[2], m[6], m[10]]
        const axis = up.findIndex(
            (n) => Math.abs(n) > 0.999 * Math.hypot(...up)
        )
        if (axis < 0) return
        const sign = Math.sign(up[axis]) * (bottom ? -1 : 1)
        let plans = this.#cache.get(geometry)
        if (!plans) this.#cache.set(geometry, (plans = new Map()))
        const key = [axis, sign, ...kinds].join()
        if (!plans.has(key))
            plans.set(key, this.#classify(THREE, geometry, kinds, axis, sign))
        const plan = plans.get(key)
        if (!plan) return
        const matte = material[plan.shell].clone()
        matte.roughness = 0.94
        matte.metalness = 0
        matte.envMapIntensity = 0.22
        matte.color.multiplyScalar(0.7)
        mesh.material = [...material, matte]
        mesh.geometry = plan.view
    }

    /** Respect explicit optical treatments, paints and textured markings. */
    static #kind(m) {
        if (
            !m?.isMeshStandardMaterial ||
            m.isMeshPhysicalMaterial ||
            !m.visible ||
            m.transparent ||
            m.opacity < 1 ||
            m.map ||
            m.normalMap ||
            m.roughnessMap ||
            m.metalnessMap ||
            m.emissive?.getHex() ||
            m.vertexColors
        )
            return ''
        const { r, g, b } = m.color
        const hi = Math.max(r, g, b)
        if (hi < 0.15 && m.metalness < 0.2 && m.roughness >= 0.6) return 'case'
        if (hi > 0.2 && Math.min(r, g, b) >= hi * 0.8 && m.metalness > 0.45)
            return 'silver'
        return ''
    }

    /** Find metal-colored islands meeting a dark, planar package roof. */
    static #classify(THREE, geometry, kinds, axis, sign) {
        const pos = geometry.attributes.position
        const index = geometry.index?.array
        const count = index?.length ?? pos.count
        const x = (axis + 1) % 3,
            y = (axis + 2) % 3
        const vertex = (i) => (index ? index[i] : i)
        const coord = (i, k) => pos.getComponent(vertex(i), k)
        const z = (i) => sign * coord(i, axis)
        let roof = -Infinity,
            left = Infinity,
            right = -Infinity
        let low = Infinity,
            high = -Infinity
        for (let i = 0; i < pos.count; i++) {
            roof = Math.max(roof, sign * pos.getComponent(i, axis))
            left = Math.min(left, pos.getComponent(i, x))
            right = Math.max(right, pos.getComponent(i, x))
            low = Math.min(low, pos.getComponent(i, y))
            high = Math.max(high, pos.getComponent(i, y))
        }
        const span = Math.min(right - left, high - low)
        if (!(span > 0)) return null
        const epsilon = 1e-5 * span
        // Weld face seams by position, never by the normal or vertex index.
        const key = (i) =>
            [coord(i, x), coord(i, y), z(i)]
                .map((n) => Math.round(n / epsilon))
                .join()
        const cap = new Map()
        const adjacent = new Map()
        const faces = new Map()
        for (const {
            start,
            count: length,
            materialIndex: slot
        } of geometry.groups) {
            const kind = kinds[slot]
            if (!kind) continue
            const end = Math.min(count, start + length)
            for (let i = start; i + 2 < end; i += 3) {
                const min = Math.min(z(i), z(i + 1), z(i + 2))
                if (kind === 'case') {
                    if (roof - min > epsilon) continue
                    for (let k = i; k < i + 3; k++) cap.set(key(k), slot)
                } else if (roof - min < 0.16 * span) {
                    const keys = [key(i), key(i + 1), key(i + 2)]
                    faces.set(i, keys)
                    for (const point of keys) {
                        if (!adjacent.has(point)) adjacent.set(point, [])
                        adjacent.get(point).push(i)
                    }
                }
            }
        }
        if (cap.size < 8 || !faces.size) return null
        const selected = new Set()
        let shell
        for (const first of faces.keys()) {
            const island = new Set([first])
            const rim = new Map()
            let depth = 0,
                area = 0
            for (const i of island) {
                const keys = faces.get(i)
                faces.delete(i)
                for (let j = 0; j < 3; j++) {
                    const k = i + j,
                        point = keys[j]
                    const h = roof - z(k)
                    depth = Math.max(depth, h)
                    if (h <= epsilon)
                        rim.set(point, {
                            x: coord(k, x),
                            y: coord(k, y),
                            slot: cap.get(point)
                        })
                    for (const neighbor of adjacent.get(point))
                        if (faces.has(neighbor)) island.add(neighbor)
                }
                // The projected pocket covers one disk. A through bore has
                // only the projection of its sides, while a post has a roof.
                area +=
                    0.5 *
                    Math.abs(
                        (coord(i + 1, x) - coord(i, x)) *
                            (coord(i + 2, y) - coord(i, y)) -
                            (coord(i + 2, x) - coord(i, x)) *
                                (coord(i + 1, y) - coord(i, y))
                    )
            }
            if (!this.#closedPocket([...rim.values()], depth, area, span))
                continue
            // Some countersunk holes cover nearly a full disk when projected.
            // Every edge below the opening must still have a second face.
            if (!this.#closedBelowRim(island, key, rim)) continue
            const owner = rim.values().next().value.slot
            if (shell !== undefined && shell !== owner) continue
            shell = owner
            for (const i of island) selected.add(i)
        }
        if (!selected.size) return null
        return {
            shell,
            view: this.#ranges(THREE, geometry, selected, kinds.length)
        }
    }

    /** Reject open seams, penetrating holes and non-manifold insert parts. */
    static #closedBelowRim(island, key, rim) {
        const edges = new Map()
        for (const i of island) {
            for (let j = 0; j < 3; j++) {
                const a = key(i + j),
                    b = key(i + ((j + 1) % 3))
                if (a === b || (rim.has(a) && rim.has(b))) continue
                const edge = a < b ? a + '|' + b : b + '|' + a
                edges.set(edge, (edges.get(edge) ?? 0) + 1)
            }
        }
        for (const count of edges.values()) if (count !== 2) return false
        return edges.size > 0
    }

    /** Require a small circular rim entirely in the lid and a shallow floor. */
    static #closedPocket(rim, depth, area, span) {
        if (
            rim.length < 8 ||
            rim.length > 1024 ||
            rim[0].slot === undefined ||
            rim.some((p) => p.slot !== rim[0].slot)
        )
            return false
        const x = rim.reduce((sum, p) => sum + p.x, 0) / rim.length
        const y = rim.reduce((sum, p) => sum + p.y, 0) / rim.length
        const radius = Math.sqrt(area / Math.PI)
        return (
            radius > 0 &&
            radius < span * 0.15 &&
            depth > radius * 0.035 &&
            depth < radius &&
            rim.every(
                (p) =>
                    Math.abs(Math.hypot(p.x - x, p.y - y) - radius) <
                    radius * 0.08
            )
        )
    }

    /** Share GPU buffers and preserve all original draw and selection indices. */
    static #ranges(THREE, geometry, selected, slot) {
        const view = new THREE.BufferGeometry()
        view.setIndex(geometry.index)
        for (const [name, attr] of Object.entries(geometry.attributes))
            view.setAttribute(name, attr)
        view.setDrawRange(geometry.drawRange.start, geometry.drawRange.count)
        view.userData = { ...geometry.userData }
        for (const { start, count, materialIndex } of geometry.groups) {
            let from = start
            let current = selected.has(start) ? slot : materialIndex
            for (let i = start + 3; i < start + count; i += 3) {
                const next = selected.has(i) ? slot : materialIndex
                if (current === next) continue
                view.addGroup(from, i - from, current)
                from = i
                current = next
            }
            view.addGroup(from, start + count - from, current)
        }
        return view
    }
}
