/**
 * Finds meshes of an export that have the same shape and look, wherever they
 * lie. A GLTF file needs the triangles of such a shape only once, because every
 * node states a place of its own. Boards repeat most of their pads, vias,
 * letters, and parts many times.
 */
export class PcbAssemblyGltfSharedShapes {
    /** Coordinates count in steps of this many mils, far less than is visible. */
    static #STEP = 0.001

    /**
     * Part of a step by which the borders of all steps are moved. Halves,
     * tenths, and other plain numbers lie away from the borders then, where the
     * rounding of computed coordinates would tell equal shapes apart.
     */
    static #BORDER = 0.37

    /** @type {Map<string, { index: number | null, mesh: object, origin: number[] }[]>} */
    #shapes = new Map()

    /** @type {Map<string, number>} */
    #numbers = new Map()

    /** @type {WeakMap<object, number>} */
    #numbersOfObjects = new WeakMap()

    /**
     * Returns the shape of a mesh, and the way from the first mesh of that
     * shape to this one.
     * @param {{ vertices: number[][], faces: number[][] }} mesh Source mesh.
     * @param {unknown[]} look Everything besides the shape that makes a difference in the file.
     * @returns {{ shape: { index: number | null }, offset: number[] }} The caller sets the `index` of a new shape, which is `null`.
     */
    place(mesh, look) {
        const origin = [0, 1, 2].map((axis) =>
            PcbAssemblyGltfSharedShapes.#coordinate(mesh.vertices[0], axis)
        )
        const key = [
            ...look.map((value) => this.#numberOf(value)),
            mesh.vertices.length,
            mesh.faces.length,
            PcbAssemblyGltfSharedShapes.#hash(mesh, origin)
        ].join(':')
        const candidates = this.#shapes.get(key) || []
        let shape = candidates.find((candidate) =>
            PcbAssemblyGltfSharedShapes.#isSame(candidate, mesh, origin)
        )
        if (!shape) {
            shape = { index: null, mesh, origin }
            this.#shapes.set(key, [...candidates, shape])
        }

        return {
            shape,
            offset: origin.map((value, axis) => value - shape.origin[axis])
        }
    }

    /**
     * Gives equal values the same number. Pictures and colors of a model may be
     * long, but all meshes of the model refer to the same objects.
     * @param {unknown} value Value.
     * @returns {number}
     */
    #numberOf(value) {
        const isObject = Boolean(value) && typeof value === 'object'
        const known = isObject ? this.#numbersOfObjects.get(value) : undefined
        if (known !== undefined) return known

        const text = String(JSON.stringify(value))
        const number = this.#numbers.get(text) ?? this.#numbers.size
        this.#numbers.set(text, number)
        if (isObject) this.#numbersOfObjects.set(value, number)
        return number
    }

    /**
     * Sums up the corners and faces of a mesh in one number.
     * @param {{ vertices: number[][], faces: number[][] }} mesh Source mesh.
     * @param {number[]} origin Point that the corners count from.
     * @returns {number}
     */
    static #hash(mesh, origin) {
        let hash = 0
        for (const vertex of mesh.vertices) {
            for (let axis = 0; axis < 3; axis += 1) {
                const way =
                    PcbAssemblyGltfSharedShapes.#coordinate(vertex, axis) -
                    origin[axis]
                hash = PcbAssemblyGltfSharedShapes.#mix(
                    hash,
                    Math.floor(
                        way / PcbAssemblyGltfSharedShapes.#STEP +
                            PcbAssemblyGltfSharedShapes.#BORDER
                    )
                )
            }
        }
        for (const face of mesh.faces) {
            hash = PcbAssemblyGltfSharedShapes.#mix(hash, face?.length)
            for (const index of face || []) {
                hash = PcbAssemblyGltfSharedShapes.#mix(hash, index)
            }
        }
        return hash
    }

    /**
     * Adds a whole number to a hash.
     * @param {number} hash Hash so far.
     * @param {number} value Whole number.
     * @returns {number}
     */
    static #mix(hash, value) {
        const mixed = Math.imul(hash ^ value, 0x5bd1e995)
        return mixed ^ (mixed >>> 15)
    }

    /**
     * Tells whether a mesh has the same corners and faces as a known shape.
     * @param {{ mesh: { vertices: number[][], faces: number[][] }, origin: number[] }} shape Known shape.
     * @param {{ vertices: number[][], faces: number[][] }} mesh Source mesh with as many corners and faces.
     * @param {number[]} origin Point that the corners of the mesh count from.
     * @returns {boolean}
     */
    static #isSame(shape, mesh, origin) {
        const { vertices, faces } = shape.mesh
        const offset = origin.map((value, axis) => value - shape.origin[axis])
        const coordinate = PcbAssemblyGltfSharedShapes.#coordinate

        return (
            mesh.vertices.every((vertex, index) => {
                for (let axis = 0; axis < 3; axis += 1) {
                    const difference =
                        coordinate(vertex, axis) -
                        coordinate(vertices[index], axis) -
                        offset[axis]
                    if (
                        !(
                            Math.abs(difference) <
                            PcbAssemblyGltfSharedShapes.#STEP
                        )
                    ) {
                        return false
                    }
                }
                return true
            }) &&
            mesh.faces.every(
                (face, index) =>
                    face?.length === faces[index]?.length &&
                    (face || []).every(
                        (corner, place) => corner === faces[index][place]
                    )
            )
        )
    }

    /**
     * Reads one coordinate of a corner.
     * @param {number[] | null | undefined} vertex Corner.
     * @param {number} axis Axis.
     * @returns {number}
     */
    static #coordinate(vertex, axis) {
        return Number(vertex?.[axis] || 0)
    }
}
