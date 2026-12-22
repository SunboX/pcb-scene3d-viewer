import { PcbAssemblyAffineMatrix } from './PcbAssemblyAffineMatrix.mjs'
import { PcbAssemblyThreeMfReader } from './PcbAssemblyThreeMfReader.mjs'

// The 3D view draws triangles without a color in white too.
const DEFAULT_COLOR = Object.freeze([1, 1, 1, 1])

/**
 * Turns the objects that a 3MF file shows into assembly meshes, one for every
 * color of an object.
 */
export class PcbAssemblyThreeMfModelMeshParser {
    /**
     * Parses one 3MF file.
     * @param {Uint8Array} bytes File bytes.
     * @param {string} [name] Name for objects that have none.
     * @returns {{ name: string, vertices: number[][], faces: number[][], color: number[], opacity?: number, vertexColors?: number[][] }[]}
     */
    static parse(bytes, name = '') {
        const { rootPath, parts } = PcbAssemblyThreeMfReader.read(bytes)
        const root = parts.get(rootPath)
        const scale = root.milPerUnit
        const unitMatrix = [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0]
        const meshes = []

        for (const item of root.items) {
            PcbAssemblyThreeMfModelMeshParser.#appendObject(
                { parts, meshes, name: name || '3mf-model' },
                item,
                rootPath,
                unitMatrix,
                []
            )
        }
        if (!meshes.length) {
            throw new Error('No triangle geometry was found in 3MF.')
        }

        return meshes
    }

    /**
     * Appends the meshes of one referenced object and of its components.
     * @param {{ parts: Map<string, import('./PcbAssemblyThreeMfReader.mjs').ThreeMfPart>, meshes: object[], name: string }} state Parser state.
     * @param {import('./PcbAssemblyThreeMfReader.mjs').ThreeMfReference} reference Reference to the object.
     * @param {string} ownPath Part that holds the reference.
     * @param {number[]} parentMatrix Matrix of the parent.
     * @param {object[]} parents Objects that the reference lies in.
     * @returns {void}
     */
    static #appendObject(state, reference, ownPath, parentMatrix, parents) {
        const path = reference.path || ownPath
        const part = state.parts.get(path)
        const object = part?.objects.get(reference.objectId)
        // An object that holds itself has no end.
        if (!object || parents.includes(object)) return

        const matrix = PcbAssemblyAffineMatrix.multiply(
            parentMatrix,
            reference.matrix
        )
        state.meshes.push(
            ...PcbAssemblyThreeMfModelMeshParser.#objectMeshes(
                object,
                part.palettes,
                matrix,
                object.name || state.name
            )
        )
        for (const component of object.components) {
            PcbAssemblyThreeMfModelMeshParser.#appendObject(
                state,
                component,
                path,
                matrix,
                [...parents, object]
            )
        }
    }

    /**
     * Builds the meshes of the triangles of one object.
     * @param {import('./PcbAssemblyThreeMfReader.mjs').ThreeMfObject} object Object.
     * @param {Map<string, number[][]>} palettes Color lists of the part.
     * @param {number[]} matrix Matrix from the object into mils.
     * @param {string} name Name of the object.
     * @returns {object[]}
     */
    static #objectMeshes(object, palettes, matrix, name) {
        const isMirrored = PcbAssemblyAffineMatrix.determinant(matrix) < 0
        const vertices = object.vertices.map((vertex) =>
            PcbAssemblyAffineMatrix.transformPoint(matrix, vertex)
        )
        const groups = new Map()

        for (const { corners, paletteId, colorIndexes } of object.triangles) {
            if (!corners.every((index) => vertices[index])) continue
            const palette = palettes.get(paletteId)
            const colors = colorIndexes.map(
                (index) => palette?.[index] || DEFAULT_COLOR
            )
            const keys = colors.map((color) => color.join(' '))
            const isBlend = keys.some((key) => key !== keys[0])
            const group = PcbAssemblyThreeMfModelMeshParser.#group(
                groups,
                isBlend ? 'blend' : keys[0],
                isBlend ? null : colors[0]
            )
            const face = corners.map((source, corner) =>
                PcbAssemblyThreeMfModelMeshParser.#vertexIndex(
                    group,
                    isBlend ? source + ' ' + keys[corner] : source,
                    vertices[source],
                    colors[corner]
                )
            )
            group.faces.push(isMirrored ? face.reverse() : face)
        }

        return [...groups.values()].map((group, index) => ({
            name: groups.size > 1 ? name + '-' + (index + 1) : name,
            vertices: group.vertices,
            faces: group.faces,
            ...PcbAssemblyThreeMfModelMeshParser.#colorFields(group)
        }))
    }

    /**
     * Returns the group of triangles with one color, or with colors that blend.
     * @param {Map<string, object>} groups Mutable groups.
     * @param {string} key Key of the group.
     * @param {number[] | null} color Color of the group, `null` when it blends.
     * @returns {object}
     */
    static #group(groups, key, color) {
        if (!groups.has(key)) {
            groups.set(key, {
                color,
                indexes: new Map(),
                vertices: [],
                vertexColors: [],
                faces: []
            })
        }

        return groups.get(key)
    }

    /**
     * Returns the index of a vertex in a group and adds the vertex once.
     * @param {object} group Mutable group.
     * @param {string | number} key Key of the vertex.
     * @param {number[]} vertex Vertex.
     * @param {number[]} color Color of the vertex.
     * @returns {number}
     */
    static #vertexIndex(group, key, vertex, color) {
        if (!group.indexes.has(key)) {
            group.indexes.set(key, group.vertices.length)
            group.vertices.push(vertex)
            group.vertexColors.push(color)
        }

        return group.indexes.get(key)
    }

    /**
     * Builds the color fields of a mesh. The color of a mesh and those of its
     * vertices multiply. A blend gets the strongest value of every channel, so
     * that formats with one color per mesh come close to it.
     * @param {{ color: number[] | null, vertexColors: number[][] }} group Group.
     * @returns {{ color: number[], opacity?: number, vertexColors?: number[][] }}
     */
    static #colorFields({ color, vertexColors }) {
        if (!color) {
            const strongest = [0, 1, 2].map((channel) =>
                vertexColors.reduce(
                    (value, vertexColor) =>
                        Math.max(value, vertexColor[channel]),
                    0
                )
            )
            return {
                color: strongest,
                vertexColors: vertexColors.map((vertexColor) =>
                    strongest.map((value, channel) =>
                        value > 0 ? vertexColor[channel] / value : 0
                    )
                )
            }
        }
        const [red, green, blue, opacity] = color

        return {
            color: [red, green, blue],
            ...(opacity > 0 && opacity < 1 ? { opacity } : {})
        }
    }
}
