import { PcbAssemblyAffineMatrix } from './PcbAssemblyAffineMatrix.mjs'
import { PcbAssemblyGltfImageDataUri } from './PcbAssemblyGltfImageDataUri.mjs'
import { PcbAssemblyThreeMfReader } from './PcbAssemblyThreeMfReader.mjs'

// The 3D view draws triangles without a color in white too.
const DEFAULT_COLOR = Object.freeze([1, 1, 1, 1])

/**
 * Turns the objects that a 3MF file shows into assembly meshes, one for every
 * color and picture of an object.
 */
export class PcbAssemblyThreeMfModelMeshParser {
    /**
     * Parses one 3MF file.
     * @param {Uint8Array} bytes File bytes.
     * @param {string} [name] Name for objects that have none.
     * @returns {{ name: string, vertices: number[][], faces: number[][], color: number[], opacity?: number, vertexColors?: number[][], picture?: object }[]}
     */
    static parse(bytes, name = '') {
        const { rootPath, parts, pictures } =
            PcbAssemblyThreeMfReader.read(bytes)
        const root = parts.get(rootPath)
        const scale = root.milPerUnit
        const unitMatrix = [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0]
        const meshes = []

        for (const item of root.items) {
            PcbAssemblyThreeMfModelMeshParser.#appendObject(
                {
                    parts,
                    pictures: new Map(
                        [...pictures].map(([path, content]) => [
                            path,
                            PcbAssemblyGltfImageDataUri.create(content)
                        ])
                    ),
                    meshes,
                    name: name || '3mf-model'
                },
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
     * @param {{ parts: Map<string, import('./PcbAssemblyThreeMfReader.mjs').ThreeMfPart>, pictures: Map<string, string>, meshes: object[], name: string }} state Parser state.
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
                part,
                state.pictures,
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
     * @param {import('./PcbAssemblyThreeMfReader.mjs').ThreeMfPart} part Part that holds the object.
     * @param {Map<string, string>} pictures Data URIs of the pictures by name.
     * @param {number[]} matrix Matrix from the object into mils.
     * @param {string} name Name of the object.
     * @returns {object[]}
     */
    static #objectMeshes(object, part, pictures, matrix, name) {
        const isMirrored = PcbAssemblyAffineMatrix.determinant(matrix) < 0
        const vertices = object.vertices.map((vertex) =>
            PcbAssemblyAffineMatrix.transformPoint(matrix, vertex)
        )
        const groups = new Map()

        for (const triangle of object.triangles) {
            const { corners } = triangle
            if (!corners.every((index) => vertices[index])) continue
            const surface =
                PcbAssemblyThreeMfModelMeshParser.#pictureSurface(
                    triangle,
                    part,
                    pictures
                ) ||
                PcbAssemblyThreeMfModelMeshParser.#colorSurface(triangle, part)
            if (!groups.has(surface.key)) {
                groups.set(surface.key, {
                    surface,
                    indexes: new Map(),
                    vertices: [],
                    values: [],
                    faces: []
                })
            }
            const group = groups.get(surface.key)
            const face = corners.map((source, corner) =>
                PcbAssemblyThreeMfModelMeshParser.#vertexIndex(
                    group,
                    source,
                    vertices[source],
                    surface.values?.[corner]
                )
            )
            group.faces.push(isMirrored ? face.reverse() : face)
        }

        return [...groups.values()].map((group, index) => ({
            name: groups.size > 1 ? name + '-' + (index + 1) : name,
            vertices: group.vertices,
            faces: group.faces,
            ...group.surface.fields(group.values)
        }))
    }

    /**
     * Describes the surface of a triangle that shows a part of a picture.
     * @param {import('./PcbAssemblyThreeMfReader.mjs').ThreeMfTriangle} triangle Triangle.
     * @param {import('./PcbAssemblyThreeMfReader.mjs').ThreeMfPart} part Part that holds the triangle.
     * @param {Map<string, string>} pictures Data URIs of the pictures by name.
     * @returns {{ key: string, values: number[][], fields: (values: number[][]) => object } | null} Surface, `null` without a picture.
     */
    static #pictureSurface({ paletteId, colorIndexes }, part, pictures) {
        const list = part.textureGroups.get(paletteId)
        const texture = part.textures.get(list?.textureId)
        const uri = pictures.get(texture?.path)
        const values = colorIndexes.map((index) => list?.coordinates[index])
        if (!uri || !values.every((value) => value?.every(Number.isFinite))) {
            return null
        }

        return {
            key: 'picture ' + list.textureId,
            values,
            fields: (coordinates) => ({
                color: DEFAULT_COLOR.slice(0, 3),
                picture: {
                    uri,
                    wrapS: texture.wrapS,
                    wrapT: texture.wrapT,
                    isPixelated: texture.isPixelated,
                    // The file counts from the lower edge of the picture up.
                    coordinates: coordinates.map(([u, v]) => [u, 1 - v])
                }
            })
        }
    }

    /**
     * Describes the surface of a triangle with one color, or with a color for
     * every corner.
     * @param {import('./PcbAssemblyThreeMfReader.mjs').ThreeMfTriangle} triangle Triangle.
     * @param {import('./PcbAssemblyThreeMfReader.mjs').ThreeMfPart} part Part that holds the triangle.
     * @returns {{ key: string, values?: number[][], fields: (values: number[][]) => object }}
     */
    static #colorSurface({ paletteId, colorIndexes }, part) {
        const palette = part.palettes.get(paletteId)
        const colors = colorIndexes.map(
            (index) => palette?.[index] || DEFAULT_COLOR
        )
        const key = colors[0].join(' ')
        if (colors.some((color) => color.join(' ') !== key)) {
            return {
                key: 'blend',
                values: colors,
                fields: PcbAssemblyThreeMfModelMeshParser.#blendFields
            }
        }
        const [red, green, blue, opacity] = colors[0]

        return {
            key,
            fields: () => ({
                color: [red, green, blue],
                ...(opacity > 0 && opacity < 1 ? { opacity } : {})
            })
        }
    }

    /**
     * Returns the index of a vertex in a group and adds the vertex once for
     * every value that it has.
     * @param {object} group Mutable group.
     * @param {number} source Index of the vertex in the file.
     * @param {number[]} vertex Vertex.
     * @param {number[]} [value] Color of the vertex or its place in a picture.
     * @returns {number}
     */
    static #vertexIndex(group, source, vertex, value) {
        const key = value ? source + ' ' + value.join(' ') : source
        if (!group.indexes.has(key)) {
            group.indexes.set(key, group.vertices.length)
            group.vertices.push(vertex)
            group.values.push(value)
        }

        return group.indexes.get(key)
    }

    /**
     * Builds the color fields of triangles whose corners differ. The color of a
     * mesh and those of its vertices multiply, so a blend has a white mesh.
     * @param {number[][]} colors Color of every vertex.
     * @returns {{ color: number[], vertexColors: number[][] }}
     */
    static #blendFields(colors) {
        return {
            color: [1, 1, 1],
            vertexColors: colors.map((color) => color.slice(0, 3))
        }
    }
}
