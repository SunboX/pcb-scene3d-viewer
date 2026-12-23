import { PcbScene3dStaticMeshes } from './PcbScene3dStaticMeshes.mjs'

/**
 * @typedef {object} PcbScene3dMeshPart
 * @property {any} mesh Mesh that the part belongs to.
 * @property {any} matrix Place of the mesh in the coordinates of the root, or null when it depends on the view.
 * @property {any} material Material of the part.
 * @property {number[]} color Color of the material.
 * @property {boolean} keepsColor Whether the material is also needed for a mesh that stays on its own.
 * @property {string} look Parts with the same one can be drawn together. Empty when the mesh has to stay on its own.
 * @property {string[]} attributes Names of the vertex attributes that its material needs.
 * @property {number} start First index or, without indexes, first vertex.
 * @property {number} count Number of indexes or vertices.
 * @property {any} [box] Box around the mesh, once it was needed.
 */

/**
 * Joins meshes that can be drawn together. Artwork is built in small batches,
 * and models consist of many bodies. Every single mesh costs time in each
 * frame, no matter how small it is.
 *
 * It works on groups that were never drawn, so nothing has to be released, and
 * whose materials are used nowhere else.
 */
export class PcbScene3dMeshMerger {
    /** Small enough that parts of a large board can be skipped off screen. */
    static #MAX_VERTICES = 300000
    /** Properties that say nothing about how a material looks. */
    static #IDENTITY_KEYS = new Set(['uuid', 'id', 'name', 'version'])

    /**
     * Joins the static opaque meshes of a group. Their vertices are moved into
     * the coordinates of the group.
     * @param {any} THREE Three.js namespace.
     * @param {any} root Group.
     * @param {Map<string, any>} [geometries] Joined geometries of earlier calls. Copies of one model use the same.
     * @returns {any} The root.
     */
    static merge(THREE, root, geometries = new Map()) {
        const lists = PcbScene3dMeshMerger.#sortIntoLists(
            PcbScene3dMeshMerger.#collectParts(THREE, root)
        )
        // A material that takes its colors from the vertices does so in every
        // mesh, so all lists that are drawn with it need them.
        const colorfulMaterials = new Set(
            lists
                .filter(([first, ...others]) =>
                    others.some(
                        (part) => !PcbScene3dMeshMerger.#sameColor(first, part)
                    )
                )
                .map(([{ material }]) => material)
        )
        const joinedMeshes = new Set(
            lists
                .filter(
                    (parts) =>
                        parts.length > 1 ||
                        colorfulMaterials.has(parts[0].material)
                )
                .flatMap((parts) => parts.map(({ mesh }) => mesh))
        )
        for (const parts of lists) {
            const [{ mesh, material }] = parts
            // The other parts of a mesh with several materials need a place too.
            if (!joinedMeshes.has(mesh)) continue
            root.add(
                PcbScene3dMeshMerger.#join(
                    THREE,
                    parts,
                    colorfulMaterials.has(material),
                    geometries
                )
            )
        }
        for (const mesh of joinedMeshes) mesh.removeFromParent()
        PcbScene3dStaticMeshes.removeEmptyGroups(root)
        return root
    }

    /**
     * Lists the opaque parts of all meshes below a group.
     * @param {any} THREE Three.js namespace.
     * @param {any} root Group.
     * @returns {PcbScene3dMeshPart[]}
     */
    static #collectParts(THREE, root) {
        const parts = PcbScene3dStaticMeshes.collect(THREE, root)
            .flatMap((entry) => PcbScene3dMeshMerger.#partsOf(entry))
            // All others are drawn after them anyway.
            .filter(({ material }) => PcbScene3dMeshMerger.#isOpaque(material))
        const movableMeshes = new Set(
            parts.filter(({ look }) => look).map(({ mesh }) => mesh)
        )
        const fixedMaterials = new Set()
        root.traverse((node) => {
            if (node.material && !movableMeshes.has(node)) {
                for (const material of [node.material].flat()) {
                    fixedMaterials.add(material)
                }
            }
        })
        for (const part of parts) {
            part.keepsColor = fixedMaterials.has(part.material)
        }
        return parts
    }

    /**
     * Tells whether three.js draws a material together with the opaque ones.
     * @param {any} material Material.
     * @returns {boolean}
     */
    static #isOpaque(material) {
        return !material.transparent && !(material.transmission > 0)
    }

    /**
     * Tells whether two parts have the same color.
     * @param {PcbScene3dMeshPart} left One part.
     * @param {PcbScene3dMeshPart} right Other part.
     * @returns {boolean}
     */
    static #sameColor(left, right) {
        return left.color.every(
            (value, channel) => value === right.color[channel]
        )
    }

    /**
     * Sorts parts into lists that are drawn at once, in the same order as
     * three.js draws them one by one. Where two surfaces lie in the same place,
     * the last one is seen, so a part only joins an earlier list when nothing
     * in between can touch it.
     * @param {PcbScene3dMeshPart[]} parts Parts.
     * @returns {PcbScene3dMeshPart[][]}
     */
    static #sortIntoLists(parts) {
        const lists = []
        const counts = new Map()
        const sortedParts = [...parts].sort(
            (left, right) =>
                left.mesh.renderOrder - right.mesh.renderOrder ||
                left.material.id - right.material.id
        )
        for (const part of sortedParts) {
            const list = PcbScene3dMeshMerger.#findList(lists, part)
            const count = part.count + (counts.get(list) ?? Infinity)
            if (count <= PcbScene3dMeshMerger.#MAX_VERTICES) {
                list.push(part)
                counts.set(list, count)
            } else {
                lists.push([part])
                counts.set(lists.at(-1), part.count)
            }
        }
        return lists
    }

    /**
     * Finds the last list that looks like a part and that it may join.
     * @param {PcbScene3dMeshPart[][]} lists Lists in drawing order.
     * @param {PcbScene3dMeshPart} part Part to draw after them.
     * @returns {PcbScene3dMeshPart[] | null}
     */
    static #findList(lists, part) {
        if (!part.look) return null

        for (let index = lists.length - 1; index >= 0; index -= 1) {
            const list = lists[index]
            if (PcbScene3dMeshMerger.#canJoin(list[0], part)) return list
            if (
                list.some((other) =>
                    PcbScene3dMeshMerger.#mayTouch(other, part)
                )
            ) {
                return null
            }
        }
        return null
    }

    /**
     * Tells whether a part can be drawn with the material of a list.
     * @param {PcbScene3dMeshPart} first First part of the list.
     * @param {PcbScene3dMeshPart} part Other part.
     * @returns {boolean}
     */
    static #canJoin(first, part) {
        return (
            first.look === part.look &&
            (!first.keepsColor || PcbScene3dMeshMerger.#sameColor(first, part))
        )
    }

    /**
     * Tells whether two parts can have surfaces in the same place.
     * @param {PcbScene3dMeshPart} left One part.
     * @param {PcbScene3dMeshPart} right Other part.
     * @returns {boolean}
     */
    static #mayTouch(left, right) {
        // The faces of one body do not cover each other.
        return (
            left.mesh !== right.mesh &&
            PcbScene3dMeshMerger.#boxOf(left).intersectsBox(
                PcbScene3dMeshMerger.#boxOf(right)
            )
        )
    }

    /**
     * Returns the box around the mesh of a part.
     * @param {PcbScene3dMeshPart} part Part.
     * @returns {any}
     */
    static #boxOf(part) {
        if (!part.box) {
            const { mesh, matrix } = part
            // Instances, bones, and batches reach farther than their geometry.
            const source = mesh.computeBoundingBox ? mesh : mesh.geometry
            if (!source.boundingBox) source.computeBoundingBox()
            part.box = source.boundingBox.clone()
            // Points are squares that face the view, whatever size they have.
            if (matrix && !mesh.isPoints) part.box.applyMatrix4(matrix)
            else {
                part.box.min.setScalar(-Infinity)
                part.box.max.setScalar(Infinity)
            }
        }
        return part.box
    }

    /**
     * Lists the parts of a mesh, one per material.
     * @param {{ mesh: any, matrix: any, isPlain: boolean }} entry Mesh with its place.
     * @returns {PcbScene3dMeshPart[]}
     */
    static #partsOf({ mesh, matrix, isPlain }) {
        const isMovable = isPlain && PcbScene3dMeshMerger.#isMovable(mesh)
        const traits =
            Boolean(mesh.geometry.index) +
            ' ' +
            PcbScene3dStaticMeshes.traits(mesh)
        return PcbScene3dMeshMerger.#ranges(mesh).map((range) => ({
            ...range,
            mesh,
            matrix,
            attributes: PcbScene3dMeshMerger.#attributes(range.material),
            color: range.material.color?.toArray() ?? [1, 1, 1],
            keepsColor: false,
            look: isMovable
                ? traits + ' ' + PcbScene3dMeshMerger.#look(range.material)
                : ''
        }))
    }

    /**
     * Tells whether the vertices of a mesh can be moved into another one.
     * @param {any} mesh Mesh.
     * @returns {boolean}
     */
    static #isMovable({ geometry, material }) {
        return [material].flat().every(
            (entry) =>
                PcbScene3dMeshMerger.#isPlain(entry) &&
                PcbScene3dMeshMerger.#attributes(entry).every((name) => {
                    const attribute = geometry.attributes[name]
                    return (
                        attribute?.array instanceof Float32Array &&
                        attribute.itemSize === 3 &&
                        !attribute.isInterleavedBufferAttribute
                    )
                })
        )
    }

    /**
     * Names the vertex attributes that a material needs.
     * @param {any} material Material.
     * @returns {string[]}
     */
    static #attributes(material) {
        const names = ['position']
        if (!material.isMeshBasicMaterial) names.push('normal')
        if (material.vertexColors) names.push('color')
        return names
    }

    /**
     * Tells whether a material is opaque, needs no texture coordinates, and
     * does nothing of its own when it is drawn.
     * @param {any} material Material.
     * @returns {boolean}
     */
    static #isPlain(material) {
        return (
            Boolean(material) &&
            PcbScene3dMeshMerger.#isOpaque(material) &&
            !material.isShaderMaterial &&
            !Object.values(material).some(
                (value) => value?.isTexture || typeof value === 'function'
            )
        )
    }

    /**
     * Lists the parts of a mesh, one per material.
     * @param {any} mesh Mesh.
     * @returns {{ material: any, start: number, count: number }[]}
     */
    static #ranges({ geometry, material }) {
        const total =
            (geometry.index ?? geometry.attributes.position)?.count ?? 0
        if (!Array.isArray(material)) {
            return [{ material, start: 0, count: total }]
        }

        return geometry.groups
            .map((group) => ({
                material: material[group.materialIndex],
                start: group.start,
                count: Math.min(group.count, total - group.start)
            }))
            .filter((range) => range.material && range.count > 0)
    }

    /**
     * Describes how a material looks apart from its color. Vertices can have
     * a color too.
     * @param {any} material Material.
     * @returns {string}
     */
    static #look(material) {
        return JSON.stringify(
            Object.entries(material)
                .filter(
                    ([key, value]) =>
                        key !== 'color' &&
                        !PcbScene3dMeshMerger.#IDENTITY_KEYS.has(key) &&
                        (value?.isColor ||
                            Array.isArray(value) ||
                            typeof value !== 'object')
                )
                .map(([key, value]) => [
                    key,
                    value?.isColor ? value.toArray() : value
                ])
        )
    }

    /**
     * Joins the parts of a list into one mesh. It keeps the material of the
     * first one and with it the place of the list in the drawing order.
     * @param {any} THREE Three.js namespace.
     * @param {PcbScene3dMeshPart[]} parts Parts.
     * @param {boolean} isColorful Whether the vertices take over the colors of the materials.
     * @param {Map<string, any>} geometries Joined geometries of earlier calls.
     * @returns {any}
     */
    static #join(THREE, parts, isColorful, geometries) {
        const [{ mesh, material, attributes }] = parts
        const key = [
            attributes,
            ...parts.map((part) => [
                part.mesh.geometry.uuid,
                part.start,
                part.count,
                ...part.matrix.elements,
                ...(isColorful ? part.color : [])
            ])
        ].join(';')
        if (!geometries.has(key)) {
            geometries.set(
                key,
                PcbScene3dMeshMerger.#buildGeometry(THREE, parts, isColorful)
            )
        }
        if (isColorful) {
            material.color.setRGB(1, 1, 1)
            material.vertexColors = true
        }
        return PcbScene3dStaticMeshes.withTraits(
            new THREE.Mesh(geometries.get(key), material),
            mesh
        )
    }

    /**
     * Builds the common geometry of parts.
     * @param {any} THREE Three.js namespace.
     * @param {PcbScene3dMeshPart[]} parts Parts.
     * @param {boolean} isColorful Whether the vertices take over the colors of the materials.
     * @returns {any}
     */
    static #buildGeometry(THREE, parts, isColorful) {
        const [{ mesh, attributes }] = parts
        const geometry = new THREE.BufferGeometry()
        const sources = parts.map((part) => ({
            part,
            ...PcbScene3dMeshMerger.#usedVertices(part)
        }))
        for (const name of attributes) {
            geometry.setAttribute(
                name,
                PcbScene3dMeshMerger.#joinAttribute(THREE, sources, name)
            )
        }
        if (isColorful) {
            geometry.setAttribute(
                'color',
                PcbScene3dMeshMerger.#joinColors(
                    THREE,
                    sources,
                    geometry.attributes.color?.array
                )
            )
        }
        if (mesh.geometry.index) {
            geometry.setIndex(PcbScene3dMeshMerger.#joinIndexes(THREE, sources))
        }
        return geometry
    }

    /**
     * Gives every vertex the color of its material.
     * @param {any} THREE Three.js namespace.
     * @param {object[]} sources Parts with their vertices.
     * @param {Float32Array} [shades] Colors that the vertices had before.
     * @returns {any}
     */
    static #joinColors(THREE, sources, shades) {
        const values = new Float32Array(
            sources.reduce((total, { count }) => total + count, 0) * 3
        )
        let offset = 0
        for (const { part, count } of sources) {
            const [red, green, blue] = part.color
            const end = offset + count * 3
            for (; offset < end; offset += 3) {
                values[offset] = red * (shades?.[offset] ?? 1)
                values[offset + 1] = green * (shades?.[offset + 1] ?? 1)
                values[offset + 2] = blue * (shades?.[offset + 2] ?? 1)
            }
        }
        return new THREE.BufferAttribute(values, 3)
    }

    /**
     * Finds the vertices that a part uses.
     * @param {PcbScene3dMeshPart} part Part.
     * @returns {{ start: number, count: number, vertices: Uint32Array | null, places: Uint32Array | null }} Range of vertices, or a list of them with the place of each one in this list.
     */
    static #usedVertices({ mesh, start, count }) {
        const { index, attributes } = mesh.geometry
        const total = attributes.position.count
        if (!index) return { start, count, vertices: null, places: null }
        if (count === index.count) {
            return { start: 0, count: total, vertices: null, places: null }
        }

        // Zero means that a vertex is not in the list yet.
        const places = new Uint32Array(total)
        const vertices = new Uint32Array(Math.min(count, total))
        let used = 0
        for (let offset = start; offset < start + count; offset += 1) {
            const vertex = index.array[offset]
            if (places[vertex]) continue
            vertices[used] = vertex
            used += 1
            places[vertex] = used
        }
        return { start: 0, count: used, vertices, places }
    }

    /**
     * Joins one vertex attribute of all sources.
     * @param {any} THREE Three.js namespace.
     * @param {object[]} sources Parts with their vertices.
     * @param {string} name Name of the attribute.
     * @returns {any}
     */
    static #joinAttribute(THREE, sources, name) {
        const identity = new THREE.Matrix4()
        const values = new Float32Array(
            sources.reduce((total, { count }) => total + count, 0) * 3
        )
        let offset = 0
        for (const { part, start, count, vertices } of sources) {
            const { array } = part.mesh.geometry.attributes[name]
            const range = values.subarray(offset, offset + count * 3)
            offset += count * 3
            if (vertices) {
                for (let index = 0; index < count; index += 1) {
                    const vertex = vertices[index] * 3
                    range[index * 3] = array[vertex]
                    range[index * 3 + 1] = array[vertex + 1]
                    range[index * 3 + 2] = array[vertex + 2]
                }
            } else {
                range.set(array.subarray(start * 3, (start + count) * 3))
            }
            if (name === 'color' || part.matrix.equals(identity)) continue

            const attribute = new THREE.BufferAttribute(range, 3)
            if (name === 'position') attribute.applyMatrix4(part.matrix)
            else {
                attribute.applyNormalMatrix(
                    new THREE.Matrix3().getNormalMatrix(part.matrix)
                )
            }
        }
        return new THREE.BufferAttribute(values, 3)
    }

    /**
     * Joins the indexes of all sources.
     * @param {any} THREE Three.js namespace.
     * @param {object[]} sources Parts with their vertices.
     * @returns {any}
     */
    static #joinIndexes(THREE, sources) {
        const values = new Uint32Array(
            sources.reduce((total, { part }) => total + part.count, 0)
        )
        let length = 0
        let vertexOffset = 0
        for (const { part, count, places } of sources) {
            const { array } = part.mesh.geometry.index
            const end = part.start + part.count
            for (let offset = part.start; offset < end; offset += 1) {
                const vertex = array[offset]
                values[length] =
                    vertexOffset + (places ? places[vertex] - 1 : vertex)
                length += 1
            }
            vertexOffset += count
        }
        return new THREE.BufferAttribute(values, 1)
    }
}
