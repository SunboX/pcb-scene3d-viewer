import { PcbAssemblyColor } from './PcbAssemblyColor.mjs'
import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'

/**
 * Finds the remaining parts of gold and silver contacts. CAD models often draw one pin in
 * several parts, of which only one meets the board. The others show no sign of
 * a contact by themselves, but have its color and its slender shape.
 */
export class PcbScene3dContactParts {
    // Tips and shoulders may be a little thicker than the part in the hole.
    static #TOLERANCE = 1.5
    #three
    #islands = new WeakMap()

    /** @param {any} THREE Three.js namespace. */
    constructor(THREE) {
        this.#three = THREE
    }

    /**
     * Extends the finish of confirmed contacts to the parts that continue them.
     * A body of the same color, such as a shield, is thicker and keeps its
     * finish.
     * @param {any} root Placed model.
     * @param {{ mesh: any, slot: number, part: object, geometry: any }[]} parts All parts of the model.
     * @param {Set<object>} confirmed Parts that were identified as contacts.
     * @param {(material: any) => any} plate Returns the finished material of a contact.
     * @returns {void}
     */
    extend(root, parts, confirmed, plate) {
        const contacts = new Map()
        for (const entry of confirmed) {
            const material = PcbScene3dContactParts.#material(entry)
            if (
                !PcbScene3dContactParts.#isPlain(material) ||
                !(
                    PcbScene3dMaterialFinish.isGilded(material) ||
                    PcbScene3dMaterialFinish.isTinned(material)
                )
            )
                continue
            const key = material.color.getHex()
            if (!contacts.has(key)) contacts.set(key, [])
            contacts.get(key).push(entry)
        }
        if (!contacts.size) return

        const inverse = root.matrixWorld.clone().invert()
        const limits = new Map()
        for (const entry of parts) {
            if (confirmed.has(entry)) continue
            const material = PcbScene3dContactParts.#material(entry)
            if (
                !PcbScene3dContactParts.#isPlain(material) ||
                !PcbScene3dContactParts.#isReplaceable(material)
            )
                continue
            const key = material.color.getHex()
            const sources = contacts.get(key)
            if (!sources) continue
            if (!limits.has(key))
                limits.set(
                    key,
                    sources.flatMap((source) => this.#sizes(source, inverse))
                )
            const slender = this.#sizes(entry, inverse).every(
                ([thickness, width]) =>
                    limits
                        .get(key)
                        .some(
                            (limit) =>
                                thickness <=
                                    limit[0] *
                                        PcbScene3dContactParts.#TOLERANCE &&
                                width <=
                                    limit[1] * PcbScene3dContactParts.#TOLERANCE
                        )
            )
            if (!slender) continue
            const finished = plate(material)
            if (Array.isArray(entry.mesh.material))
                entry.mesh.material[entry.slot] = finished
            else entry.mesh.material = finished
        }
    }

    /**
     * Reads the current material of a part.
     * @param {{ mesh: any, slot: number }} entry Part of a model.
     * @returns {any}
     */
    static #material({ mesh, slot }) {
        return Array.isArray(mesh.material)
            ? mesh.material[slot]
            : mesh.material
    }

    /**
     * Only a plain color can be compared. Textures, vertex colors, and optical
     * properties of the source take precedence.
     * @param {any} material Material of a part.
     * @returns {boolean}
     */
    static #isPlain(material) {
        return Boolean(
            (material?.isMeshStandardMaterial ||
                material?.isMeshPhongMaterial) &&
            !(material.transmission > 0) &&
            !material.map &&
            !material.vertexColors &&
            !material.metalnessMap &&
            !material.roughnessMap
        )
    }

    /**
     * Metal that the source describes itself keeps its finish. Plastic and the
     * finish that the viewer only inferred from the color can be replaced.
     * @param {any} material Material of a part.
     * @returns {boolean}
     */
    static #isReplaceable(material) {
        return (
            !(material.metalness > 0) ||
            PcbScene3dMaterialFinish.isInferred(
                material,
                PcbAssemblyColor.toDisplay(material.color.toArray())
            )
        )
    }

    /**
     * Measures the two smaller extents of every connected piece in the axes of
     * the model, so the rotation of the placement has no influence.
     * @param {{ mesh: any, slot: number, part: object, geometry: any }} entry Part of a model.
     * @param {any} inverse Inverse world transform of the model.
     * @returns {number[][]} Thickness and width of each piece.
     */
    #sizes({ mesh, part, geometry }, inverse) {
        let islands = this.#islands.get(part)
        if (!islands) {
            islands = this.#split(geometry, part)
            this.#islands.set(part, islands)
        }
        const THREE = this.#three
        const transform = new THREE.Matrix4().multiplyMatrices(
            inverse,
            mesh.matrixWorld
        )
        const size = new THREE.Vector3()
        return islands.map((bounds) =>
            bounds
                .clone()
                .applyMatrix4(transform)
                .getSize(size)
                .toArray()
                .sort((a, b) => a - b)
                .slice(0, 2)
        )
    }

    /**
     * Splits a part into its connected pieces. Faces of a CAD model have
     * vertices of their own, so corners are joined by position.
     * @param {any} geometry Source geometry.
     * @param {{ bounds: any, ranges: { start: number, end: number }[] }} part Drawn ranges.
     * @returns {any[]} Bounds of each piece.
     */
    #split(geometry, part) {
        const THREE = this.#three
        const { position } = geometry.attributes
        const index = geometry.index
        const point = new THREE.Vector3()
        const step = part.bounds.getSize(point).length() * 1e-5 || 1
        const corners = new Map()
        const parents = []
        const points = []
        const find = (node) => {
            while (parents[node] !== node)
                node = parents[node] = parents[parents[node]]
            return node
        }
        for (const { start, end } of part.ranges) {
            for (let i = start; i + 2 < end; i += 3) {
                let first = -1
                for (let k = i; k < i + 3; k++) {
                    point.fromBufferAttribute(
                        position,
                        index ? index.getX(k) : k
                    )
                    const key = `${Math.round(point.x / step)},${Math.round(point.y / step)},${Math.round(point.z / step)}`
                    let node = corners.get(key)
                    if (node === undefined) {
                        node = parents.length
                        corners.set(key, node)
                        parents.push(node)
                        points.push(point.clone())
                    }
                    if (first < 0) first = find(node)
                    else parents[find(node)] = first
                }
            }
        }
        const islands = new Map()
        points.forEach((corner, node) => {
            const root = find(node)
            if (!islands.has(root)) islands.set(root, new THREE.Box3())
            islands.get(root).expandByPoint(corner)
        })
        return [...islands.values()]
    }
}
