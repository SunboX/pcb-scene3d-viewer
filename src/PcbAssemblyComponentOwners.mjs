import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbAssemblySceneFrame } from './PcbAssemblySceneFrame.mjs'
import { PcbScene3dComponentKey } from './PcbScene3dComponentKey.mjs'

/** Match assembly pieces to the same component rows that the viewer selects. */
export class PcbAssemblyComponentOwners {
    /**
     * Keep keys independent of display names, including for overlapping parts.
     * @param {{ components?: object[] }} scene Prepared scene.
     * @returns {(mesh: object) => object | undefined}
     */
    static resolver(scene) {
        const parts = scene?.components || []
        const keys = this.#group(parts, PcbScene3dComponentKey.of)
        const { ySign } = PcbAssemblySceneFrame.resolve(scene)
        let names
        return (mesh) => {
            if (mesh?.componentKey) {
                const rows = keys.get(mesh.componentKey)
                if (!rows || rows.length === 1) return rows?.[0]
                if (Number.isInteger(mesh.componentIndex)) {
                    const matches = rows.filter(
                        (part) => part.componentIndex === mesh.componentIndex
                    )
                    return matches.length === 1 ? matches[0] : undefined
                }
                // Repeated plain designators from scenes without unique keys.
                if (rows.some((part) => part.componentKey)) return undefined
                return this.#nearest(rows, mesh, ySign)
            }

            // Older assembly meshes only have a sanitized name and suffix.
            if (!mesh?.name?.startsWith('component-')) return undefined
            names ??= this.#group(parts, (part) =>
                PcbAssemblyMeshUtils.safeName(part.designator || 'component')
            )
            let name = mesh.name.slice('component-'.length)
            while (name) {
                const rows = names.get(name)
                if (rows) return this.#nearest(rows, mesh, ySign)
                const separator = name.lastIndexOf('-')
                if (separator < 0) break
                name = name.slice(0, separator)
            }
        }
    }

    /**
     * Keep all candidates for repeated references and sanitized names.
     * @param {object[]} parts Components.
     * @param {(part: object) => string} keyOf Selects a lookup key.
     * @returns {Map<string,object[]>}
     */
    static #group(parts, keyOf) {
        const groups = new Map()
        for (const part of parts) {
            const key = keyOf(part)
            const group = groups.get(key)
            if (group) group.push(part)
            else groups.set(key, [part])
        }
        return groups
    }

    /**
     * Resolve a legacy collision only if a single body is closest.
     * @param {object[]} rows Components sharing a reference.
     * @param {object} mesh Placed piece.
     * @param {number} ySign Sign of the scene's Y axis in the export.
     * @returns {object | undefined}
     */
    static #nearest(rows, mesh, ySign) {
        if (rows.length === 1) return rows[0]
        const center = [0, 0, 0]
        for (const point of mesh.vertices) {
            for (let i = 0; i < 3; i++) center[i] += point[i]
        }
        const [x, y, z] = center.map((v) => v / mesh.vertices.length)
        let nearest
        let distance = Infinity
        for (const part of rows) {
            const p = part.positionMil
            if (!p) continue
            const delta = Math.hypot(x - p.x, y - ySign * p.y, z - (p.z || 0))
            if (delta < distance) {
                distance = delta
                nearest = part
            } else if (delta === distance) nearest = undefined
        }
        return nearest
    }
}
