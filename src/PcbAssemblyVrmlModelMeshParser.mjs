import { PcbAssemblyColor } from './PcbAssemblyColor.mjs'
import { PcbAssemblyAffineMatrix } from './PcbAssemblyAffineMatrix.mjs'
import { PcbAssemblyVrmlReader } from './PcbAssemblyVrmlReader.mjs'

const DEFAULT_DIFFUSE_COLOR = [0.8, 0.8, 0.8]

/**
 * Reads the faces of VRML 2.0 models. Transforms of the file are applied to
 * the vertices, in the order the specification gives.
 */
export class PcbAssemblyVrmlModelMeshParser {
    /**
     * Parses every `IndexedFaceSet` that the scene of a file shows.
     * @param {string} text VRML source.
     * @returns {{ name: string, vertices: number[][], faces: number[][], color?: number[], opacity?: number }[]}
     */
    static parse(text) {
        const meshes = []

        for (const node of PcbAssemblyVrmlReader.read(text)) {
            PcbAssemblyVrmlModelMeshParser.#appendNode(
                node,
                PcbAssemblyAffineMatrix.IDENTITY,
                meshes
            )
        }

        return meshes.map((mesh, index) => ({
            name: 'wrl-mesh-' + (index + 1),
            ...mesh
        }))
    }

    /**
     * Appends the faces below one node.
     * @param {import('./PcbAssemblyVrmlReader.mjs').VrmlNode | unknown} node Node or another list value.
     * @param {number[]} matrix Matrix of the parent, row by row.
     * @param {object[]} meshes Mutable mesh output.
     * @returns {void}
     */
    static #appendNode(node, matrix, meshes) {
        if (!node?.fields) return
        if (node.type === 'Shape') {
            const mesh = PcbAssemblyVrmlModelMeshParser.#shapeMesh(node, matrix)
            if (mesh) meshes.push(mesh)
            return
        }

        const ownMatrix =
            node.type === 'Transform'
                ? PcbAssemblyAffineMatrix.multiply(
                      matrix,
                      PcbAssemblyVrmlModelMeshParser.#transformMatrix(node)
                  )
                : matrix
        for (const child of PcbAssemblyVrmlModelMeshParser.#shownChildren(
            node
        )) {
            PcbAssemblyVrmlModelMeshParser.#appendNode(child, ownMatrix, meshes)
        }
    }

    /**
     * Lists the children that a grouping node shows.
     * @param {import('./PcbAssemblyVrmlReader.mjs').VrmlNode} node Grouping node.
     * @returns {unknown[]}
     */
    static #shownChildren(node) {
        if (node.type === 'Switch') {
            const choice = Number(node.fields.get('whichChoice')?.[0] ?? -1)
            return [node.fields.get('choice')?.[choice]]
        }
        if (node.type === 'LOD') return [node.fields.get('level')?.[0]]

        return node.fields.get('children') || []
    }

    /**
     * Builds the mesh of one shape.
     * @param {import('./PcbAssemblyVrmlReader.mjs').VrmlNode} shape Shape node.
     * @param {number[]} matrix Matrix of the shape.
     * @returns {object | null}
     */
    static #shapeMesh(shape, matrix) {
        const geometry = shape.fields.get('geometry')?.[0]
        if (geometry?.type !== 'IndexedFaceSet') return null

        const points =
            geometry.fields.get('coord')?.[0]?.fields?.get('point') || []
        const isClockwise = geometry.fields.get('ccw')?.[0] === 'FALSE'
        const isMirrored = PcbAssemblyAffineMatrix.determinant(matrix) < 0
        const faces = PcbAssemblyVrmlModelMeshParser.#faces(
            geometry.fields.get('coordIndex') || [],
            Math.floor(points.length / 3)
        )
        if (!faces.length) return null

        // Shapes may share one list of points and use a part of it each.
        const vertexIndexes = new Map()
        const vertices = []
        const ownFaces = faces.map((face) =>
            face.map((source) => {
                if (!vertexIndexes.has(source)) {
                    vertexIndexes.set(source, vertices.length)
                    vertices.push(
                        PcbAssemblyAffineMatrix.transformPoint(
                            matrix,
                            points.slice(source * 3, source * 3 + 3)
                        )
                    )
                }
                return vertexIndexes.get(source)
            })
        )

        return {
            vertices,
            faces:
                isClockwise === isMirrored
                    ? ownFaces
                    : ownFaces.map((face) => face.reverse()),
            ...PcbAssemblyVrmlModelMeshParser.#material(shape)
        }
    }

    /**
     * Splits a coordinate index into faces.
     * @param {number[]} indexes Coordinate index, `-1` ends a face.
     * @param {number} pointCount Number of points.
     * @returns {number[][]}
     */
    static #faces(indexes, pointCount) {
        const faces = [[]]

        for (const index of indexes) {
            if (index < 0) faces.push([])
            else faces.at(-1).push(index)
        }

        return faces.filter(
            (face) =>
                face.length >= 3 && face.every((index) => index < pointCount)
        )
    }

    /**
     * Reads the material of one shape.
     * @param {import('./PcbAssemblyVrmlReader.mjs').VrmlNode} shape Shape node.
     * @returns {{ color?: number[], opacity?: number }}
     */
    static #material(shape) {
        const material = shape.fields
            .get('appearance')?.[0]
            ?.fields?.get('material')?.[0]
        if (!material?.fields) return {}

        const color = material.fields.get('diffuseColor') || []
        const opacity =
            1 - Number(material.fields.get('transparency')?.[0] || 0)

        return {
            color: PcbAssemblyColor.fromDisplay(
                (color.length >= 3 ? color : DEFAULT_DIFFUSE_COLOR)
                    .slice(0, 3)
                    .map((channel) =>
                        Math.max(Math.min(Number(channel) || 0, 1), 0)
                    )
            ),
            ...(opacity > 0 && opacity < 1 ? { opacity } : {})
        }
    }

    /**
     * Builds the matrix of one `Transform` node: it scales along the axes of
     * `scaleOrientation` and turns, both around `center`, and then moves.
     * @param {import('./PcbAssemblyVrmlReader.mjs').VrmlNode} node Transform node.
     * @returns {number[]}
     */
    static #transformMatrix(node) {
        const read = (name, fallback) => {
            const values = (node.fields.get(name) || []).map(Number)
            return values.length >= fallback.length &&
                values.every(Number.isFinite)
                ? values
                : fallback
        }
        const center = read('center', [0, 0, 0])
        const scale = read('scale', [1, 1, 1])
        const [axisX, axisY, axisZ, angle] = read(
            'scaleOrientation',
            [0, 0, 1, 0]
        )
        const move = PcbAssemblyVrmlModelMeshParser.#translation
        const turn = PcbAssemblyVrmlModelMeshParser.#rotation

        return [
            move(read('translation', [0, 0, 0])),
            move(center),
            turn(read('rotation', [0, 0, 1, 0])),
            turn([axisX, axisY, axisZ, angle]),
            [scale[0], 0, 0, 0, 0, scale[1], 0, 0, 0, 0, scale[2], 0],
            turn([axisX, axisY, axisZ, -angle]),
            move(center.map((value) => -value))
        ].reduce(PcbAssemblyAffineMatrix.multiply)
    }

    /**
     * Builds a matrix that moves.
     * @param {number[]} offset Offset.
     * @returns {number[]}
     */
    static #translation([x, y, z]) {
        return [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z]
    }

    /**
     * Builds a matrix that turns around an axis through the origin.
     * @param {number[]} rotation Axis and angle in radians.
     * @returns {number[]}
     */
    static #rotation([axisX, axisY, axisZ, angle]) {
        const length = Math.hypot(axisX, axisY, axisZ)
        if (!(length > 0)) return [...PcbAssemblyAffineMatrix.IDENTITY]

        const [x, y, z] = [axisX / length, axisY / length, axisZ / length]
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        const rest = 1 - cos

        return [
            x * x * rest + cos,
            x * y * rest - z * sin,
            x * z * rest + y * sin,
            0,
            y * x * rest + z * sin,
            y * y * rest + cos,
            y * z * rest - x * sin,
            0,
            z * x * rest - y * sin,
            z * y * rest + x * sin,
            z * z * rest + cos,
            0
        ]
    }
}
