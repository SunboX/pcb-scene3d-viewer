import { PcbScene3dStaticMeshes } from './PcbScene3dStaticMeshes.mjs'

/** @typedef {import('./PcbScene3dStaticMeshes.mjs').PcbScene3dStaticMesh} PcbScene3dStaticMesh */

/**
 * Draws equal shapes in one go. A board has thousands of pads, vias, and drill
 * walls but only few different ones, and every single mesh costs time in each
 * frame.
 */
export class PcbScene3dMeshInstancer {
    /** Small enough that parts of a large board can be skipped off screen. */
    static #MAX_INSTANCES = 256

    /**
     * Replaces meshes that share their geometry and material by instances of
     * one mesh. They become direct children of the root, and groups that have
     * nothing left are removed.
     * @param {any} THREE Three.js namespace.
     * @param {any} root Group with static meshes.
     * @returns {any} The root.
     */
    static combine(THREE, root) {
        if (!THREE.InstancedMesh) return root

        const batches = new Map()
        for (const entry of PcbScene3dStaticMeshes.collect(THREE, root)) {
            const { mesh, isPlain } = entry
            if (
                !isPlain ||
                Array.isArray(mesh.material) ||
                mesh.material.transparent
            ) {
                continue
            }

            const key = [
                mesh.geometry.uuid,
                mesh.material.uuid,
                mesh.name,
                PcbScene3dStaticMeshes.traits(mesh)
            ].join(' ')
            const batch = batches.get(key)
            if (batch) batch.push(entry)
            else batches.set(key, [entry])
        }
        const replaced = new Set()
        for (const batch of batches.values()) {
            for (const part of PcbScene3dMeshInstancer.#split(batch)) {
                if (part.length < 2) continue

                root.add(PcbScene3dMeshInstancer.#build(THREE, part))
                for (const { mesh } of part) replaced.add(mesh)
            }
        }
        PcbScene3dStaticMeshes.removeEmptyGroups(root, replaced)
        return root
    }

    /**
     * Splits many places into parts that lie close together.
     * @param {PcbScene3dStaticMesh[]} entries Meshes with their places.
     * @returns {PcbScene3dStaticMesh[][]}
     */
    static #split(entries) {
        if (entries.length <= PcbScene3dMeshInstancer.#MAX_INSTANCES) {
            return [entries]
        }

        // Elements 12 and 13 of a matrix hold the place on the board.
        const [x, y] = [12, 13].map((element) => {
            let min = Infinity
            let max = -Infinity
            for (const { matrix } of entries) {
                min = Math.min(min, matrix.elements[element])
                max = Math.max(max, matrix.elements[element])
            }
            return { element, extent: max - min }
        })
        const { element } = x.extent >= y.extent ? x : y
        const sorted = [...entries].sort(
            (first, second) =>
                first.matrix.elements[element] - second.matrix.elements[element]
        )
        const middle = Math.ceil(sorted.length / 2)
        return [sorted.slice(0, middle), sorted.slice(middle)].flatMap((part) =>
            PcbScene3dMeshInstancer.#split(part)
        )
    }

    /**
     * Builds one mesh that is drawn at all places of a list.
     * @param {any} THREE Three.js namespace.
     * @param {PcbScene3dStaticMesh[]} entries Equal meshes with their places.
     * @returns {any}
     */
    static #build(THREE, entries) {
        const [{ mesh }] = entries
        const instances = new THREE.InstancedMesh(
            mesh.geometry,
            mesh.material,
            entries.length
        )
        entries.forEach(({ matrix }, index) =>
            instances.setMatrixAt(index, matrix)
        )
        return PcbScene3dStaticMeshes.withTraits(instances, mesh)
    }
}
