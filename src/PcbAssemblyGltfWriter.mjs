import { PcbAssemblyColor } from './PcbAssemblyColor.mjs'
import { PcbAssemblyExportCoordinateFrame } from './PcbAssemblyExportCoordinateFrame.mjs'
import { PcbAssemblyGltfCorners } from './PcbAssemblyGltfCorners.mjs'
import { PcbAssemblyGltfImageDataUri } from './PcbAssemblyGltfImageDataUri.mjs'
import { PcbAssemblyGltfSceneCamera } from './PcbAssemblyGltfSceneCamera.mjs'
import { PcbAssemblyGltfSharedShapes } from './PcbAssemblyGltfSharedShapes.mjs'
import { PcbAssemblyGltfTextureMapping } from './PcbAssemblyGltfTextureMapping.mjs'
import { PcbAssemblyGltfTextures } from './PcbAssemblyGltfTextures.mjs'
import { PcbAssemblyPolygonTriangulator } from './PcbAssemblyPolygonTriangulator.mjs'

const FLOAT_COMPONENT = 5126
const UNSIGNED_SHORT_COMPONENT = 5123
const UNSIGNED_INT_COMPONENT = 5125
// The largest number of a short index has a meaning of its own.
const MAX_SHORT_CORNERS = 65535
const ARRAY_BUFFER_TARGET = 34962
const ELEMENT_ARRAY_BUFFER_TARGET = 34963
const TRIANGLES_MODE = 4
const GLB_MAGIC = 0x46546c67
const GLB_VERSION = 2
const JSON_CHUNK_TYPE = 0x4e4f534a
const BIN_CHUNK_TYPE = 0x004e4942

/**
 * Writes faceted PCB assembly meshes as GLTF 2.0 JSON or binary GLB.
 */
export class PcbAssemblyGltfWriter {
    /**
     * Writes a GLTF or GLB assembly document.
     * @param {{ name?: string, meshes?: object[], format?: string, binary?: boolean, includeSceneMetadata?: boolean, sceneCameraPreset?: string, sceneCameraAspectRatio?: number, sceneCameraFovDegrees?: number }} assembly Assembly data.
     * @returns {object | Uint8Array}
     */
    static write(assembly = {}) {
        const format = String(assembly?.format || '').toLowerCase()
        const binary = assembly?.binary === true || format === 'glb'
        const document = PcbAssemblyGltfWriter.#buildDocument(assembly, binary)

        return binary
            ? PcbAssemblyGltfWriter.#writeGlb(document.gltf, document.buffer)
            : document.gltf
    }

    /**
     * Builds the GLTF JSON tree and shared binary buffer.
     * @param {{ name?: string, meshes?: object[], includeSceneMetadata?: boolean, sceneCameraPreset?: string, sceneCameraAspectRatio?: number, sceneCameraFovDegrees?: number }} assembly Assembly data.
     * @param {boolean} binary Whether the document will be embedded in GLB.
     * @returns {{ gltf: object, buffer: Uint8Array }}
     */
    static #buildDocument(assembly, binary) {
        const state = PcbAssemblyGltfWriter.#createState()
        const sourceMeshes = Array.isArray(assembly?.meshes)
            ? assembly.meshes
            : []

        sourceMeshes.forEach((mesh) => {
            PcbAssemblyGltfWriter.#appendMesh(state, mesh)
        })
        if (assembly?.includeSceneMetadata === true) {
            PcbAssemblyGltfWriter.#appendSceneMetadata(
                state,
                sourceMeshes,
                assembly
            )
        }
        const images = binary
            ? PcbAssemblyGltfImageDataUri.pack(state.textures.images, (bytes) =>
                  PcbAssemblyGltfWriter.#appendBufferView(
                      state,
                      bytes,
                      undefined
                  )
              )
            : state.textures.images

        const buffer = PcbAssemblyGltfWriter.#concatBuffer(state.bufferParts)
        const gltf = {
            asset: {
                version: '2.0',
                generator: 'pcb-scene3d-viewer'
            },
            scene: 0,
            scenes: [
                {
                    name: PcbAssemblyGltfWriter.#safeName(
                        assembly?.name || 'pcb-assembly'
                    ),
                    nodes: state.nodes.map((_node, index) => index)
                }
            ],
            nodes: state.nodes,
            meshes: state.meshes,
            materials: state.materials,
            buffers: [
                {
                    byteLength: buffer.byteLength
                }
            ],
            bufferViews: state.bufferViews,
            accessors: state.accessors
        }

        if (!binary) {
            gltf.buffers[0].uri =
                'data:application/octet-stream;base64,' +
                PcbAssemblyGltfImageDataUri.base64(buffer)
        }
        Object.assign(gltf, state.textures.entries(images))
        if (state.cameras.length) {
            gltf.cameras = state.cameras
        }
        if (state.lights.length) {
            gltf.extensionsUsed = ['KHR_lights_punctual']
            gltf.extensions = {
                KHR_lights_punctual: {
                    lights: state.lights
                }
            }
        }

        return { gltf, buffer }
    }

    /**
     * Creates a mutable writer state object.
     * @returns {object}
     */
    static #createState() {
        return {
            bufferParts: [],
            byteLength: 0,
            bufferViews: [],
            accessors: [],
            materials: [],
            materialIndexes: new Map(),
            textures: new PcbAssemblyGltfTextures(),
            shapes: new PcbAssemblyGltfSharedShapes(),
            meshes: [],
            nodes: [],
            cameras: [],
            lights: []
        }
    }

    /**
     * Appends default camera and light nodes from scene bounds.
     * @param {object} state Writer state.
     * @param {object[]} meshes Source meshes.
     * @param {{ sceneCameraPreset?: string, sceneCameraAspectRatio?: number, sceneCameraFovDegrees?: number }} options Scene metadata options.
     * @returns {void}
     */
    static #appendSceneMetadata(state, meshes, options) {
        const bounds = PcbAssemblyGltfWriter.#sceneBounds(meshes)
        const camera = PcbAssemblyGltfSceneCamera.resolve(bounds, options)
        const cameraIndex = state.cameras.length
        state.cameras.push({
            name: 'Default Camera',
            type: 'perspective',
            perspective: camera.perspective
        })
        state.nodes.push({
            name: 'Default Camera',
            camera: cameraIndex,
            translation: camera.position,
            rotation: camera.rotation
        })

        const lightIndex = state.lights.length
        state.lights.push({
            name: 'Key Light',
            type: 'directional',
            intensity: 4
        })
        state.nodes.push({
            name: 'Key Light',
            translation: [
                camera.center[0] - camera.distance * 0.35,
                camera.center[1] + camera.distance,
                camera.center[2] + camera.distance
            ],
            extensions: {
                KHR_lights_punctual: {
                    light: lightIndex
                }
            }
        })
    }

    /**
     * Appends one mesh node to the document state. A mesh whose shape is known
     * refers to the first one and only states how far it lies from there.
     * @param {object} state Writer state.
     * @param {object} mesh Source mesh.
     * @returns {void}
     */
    static #appendMesh(state, mesh) {
        if (!mesh?.vertices?.length || !mesh.faces?.length) {
            return
        }

        const name = PcbAssemblyGltfWriter.#safeName(mesh.name || 'mesh')
        const { shape, offset } = state.shapes.place(
            mesh,
            PcbAssemblyGltfWriter.#look(mesh)
        )
        if (shape.index === null) {
            const primitives = PcbAssemblyGltfWriter.#buildPrimitives(
                state,
                mesh
            )
            if (!primitives.length) {
                return
            }
            shape.index = state.meshes.length
            state.meshes.push({ name, primitives })
        }

        const translation = PcbAssemblyExportCoordinateFrame.vertexMilToMeters(
            offset
        ).map(PcbAssemblyGltfWriter.#roundedPlace)
        state.nodes.push({
            name,
            mesh: shape.index,
            ...(translation.some(Boolean) ? { translation } : {})
        })
    }

    /**
     * Lists everything besides the shape that a file states for a mesh.
     * @param {object} mesh Source mesh.
     * @returns {unknown[]}
     */
    static #look(mesh) {
        return [
            PcbAssemblyGltfWriter.#color(
                PcbAssemblyColor.baseColorOf(mesh),
                mesh.opacity
            ),
            // The picture of a board shows another part at every other place.
            mesh.texture ? [mesh.texture, mesh.vertices[0]] : null,
            mesh.picture || null,
            mesh.material || null,
            mesh.vertexColors || null
        ]
    }

    /**
     * Builds GLTF primitives for one source mesh.
     * @param {object} state Writer state.
     * @param {object} mesh Source mesh.
     * @returns {object[]}
     */
    static #buildPrimitives(state, mesh) {
        const vertices = Array.isArray(mesh?.vertices) ? mesh.vertices : []
        const faces = Array.isArray(mesh?.faces) ? mesh.faces : []
        const pictures = PcbAssemblyGltfTextureMapping.pictures(mesh)
        const bounds = PcbAssemblyGltfTextureMapping.bounds(mesh)
        const picture = PcbAssemblyGltfTextureMapping.ownPicture(mesh)
        const vertexColors = PcbAssemblyGltfWriter.#vertexColors(mesh)
        const groups = new Map()

        faces.forEach((face) => {
            const indexes = Array.isArray(face) ? face : []
            const triangles = PcbAssemblyPolygonTriangulator.triangulateFace(
                indexes,
                vertices
            )
            const textureKind = picture
                ? 'model'
                : PcbAssemblyGltfTextureMapping.faceKind(
                      pictures,
                      PcbAssemblyGltfWriter.#sourceFaceNormal(vertices, indexes)
                  )
            const materialIndex = PcbAssemblyGltfWriter.#materialIndex(
                state,
                mesh,
                textureKind,
                picture || { uri: pictures[textureKind] || '' }
            )
            const groupKey = String(materialIndex) + ':' + textureKind
            const group =
                groups.get(groupKey) ||
                PcbAssemblyGltfWriter.#createPrimitiveGroup(
                    materialIndex,
                    textureKind !== 'solid',
                    vertexColors.length > 0
                )
            groups.set(groupKey, group)

            triangles.forEach((triangle) => {
                PcbAssemblyGltfWriter.#appendTriangle(
                    group,
                    vertices,
                    triangle,
                    textureKind === 'solid'
                        ? null
                        : (index) =>
                              picture?.coordinates[index] ||
                              PcbAssemblyGltfTextureMapping.coordinates(
                                  vertices[index],
                                  bounds
                              ),
                    vertexColors
                )
            })
        })

        return Array.from(groups.values())
            .filter((group) => group.corners.count)
            .map((group) => PcbAssemblyGltfWriter.#writePrimitive(state, group))
    }

    /**
     * Resolves normalized vertex colors parallel to source vertices.
     * @param {object} mesh Source mesh.
     * @returns {(number[] | null)[]}
     */
    static #vertexColors(mesh) {
        const vertexColors = PcbAssemblyColor.vertexColorsOf(mesh) || []

        return vertexColors.map((color) =>
            Array.isArray(color) && color.length >= 3
                ? PcbAssemblyGltfWriter.#color(color)
                : null
        )
    }

    /**
     * Creates a primitive accumulator.
     * @param {number} materialIndex Material index.
     * @param {boolean} hasPicture Whether the corners have a place in a picture.
     * @param {boolean} hasColors Whether the corners have a color each.
     * @returns {{ materialIndex: number, corners: PcbAssemblyGltfCorners }}
     */
    static #createPrimitiveGroup(materialIndex, hasPicture, hasColors) {
        return {
            materialIndex,
            corners: new PcbAssemblyGltfCorners({
                textureSize: hasPicture ? 2 : 0,
                colorSize: hasColors ? 4 : 0
            })
        }
    }

    /**
     * Appends one flat-shaded triangle.
     * @param {{ corners: PcbAssemblyGltfCorners }} group Primitive group.
     * @param {number[][]} vertices Source vertices.
     * @param {number[]} triangle Source vertex indexes.
     * @param {((index: number) => number[]) | null} texcoordOf Resolves the place of a vertex in the picture, `null` without a picture.
     * @param {(number[] | null)[]} vertexColors Optional vertex colors.
     * @returns {void}
     */
    static #appendTriangle(
        group,
        vertices,
        triangle,
        texcoordOf,
        vertexColors
    ) {
        const points = triangle.map((index) =>
            PcbAssemblyGltfWriter.#exportedVertex(vertices[index])
        )
        const normal = PcbAssemblyGltfWriter.#triangleNormal(points)

        points.forEach((point, index) =>
            group.corners.add(
                point,
                normal,
                texcoordOf?.(triangle[index]),
                vertexColors.length
                    ? vertexColors[triangle[index]] || [1, 1, 1, 1]
                    : undefined
            )
        )
    }

    /**
     * Serializes one primitive group into GLTF accessors.
     * @param {object} state Writer state.
     * @param {{ materialIndex: number, corners: PcbAssemblyGltfCorners }} group Primitive group.
     * @returns {object}
     */
    static #writePrimitive(state, group) {
        const { positions, normals, indexes, textureCoordinates, colors } =
            group.corners
        const { count } = group.corners
        const positionAccessor = PcbAssemblyGltfWriter.#appendAccessor(
            state,
            PcbAssemblyGltfWriter.#floatBytes(positions),
            FLOAT_COMPONENT,
            'VEC3',
            count,
            ARRAY_BUFFER_TARGET,
            PcbAssemblyGltfWriter.#accessorBounds(positions, 3)
        )
        const normalAccessor = PcbAssemblyGltfWriter.#appendAccessor(
            state,
            PcbAssemblyGltfWriter.#floatBytes(normals),
            FLOAT_COMPONENT,
            'VEC3',
            count,
            ARRAY_BUFFER_TARGET
        )
        const isShort = count <= MAX_SHORT_CORNERS
        const indexAccessor = PcbAssemblyGltfWriter.#appendAccessor(
            state,
            PcbAssemblyGltfWriter.#indexBytes(indexes, isShort),
            isShort ? UNSIGNED_SHORT_COMPONENT : UNSIGNED_INT_COMPONENT,
            'SCALAR',
            indexes.length,
            ELEMENT_ARRAY_BUFFER_TARGET
        )
        const attributes = {
            POSITION: positionAccessor,
            NORMAL: normalAccessor
        }

        if (textureCoordinates.length) {
            attributes.TEXCOORD_0 = PcbAssemblyGltfWriter.#appendAccessor(
                state,
                PcbAssemblyGltfWriter.#floatBytes(textureCoordinates),
                FLOAT_COMPONENT,
                'VEC2',
                count,
                ARRAY_BUFFER_TARGET
            )
        }
        if (colors.length) {
            attributes.COLOR_0 = PcbAssemblyGltfWriter.#appendAccessor(
                state,
                PcbAssemblyGltfWriter.#floatBytes(colors),
                FLOAT_COMPONENT,
                'VEC4',
                count,
                ARRAY_BUFFER_TARGET
            )
        }

        return {
            mode: TRIANGLES_MODE,
            attributes,
            indices: indexAccessor,
            material: group.materialIndex
        }
    }

    /**
     * Adds binary data and a matching accessor.
     * @param {object} state Writer state.
     * @param {Uint8Array} bytes Binary data.
     * @param {number} componentType GLTF component type.
     * @param {string} type GLTF accessor type.
     * @param {number} count Element count.
     * @param {number} target Buffer view target.
     * @param {{ min: number[], max: number[] } | null} [bounds] Optional bounds.
     * @returns {number}
     */
    static #appendAccessor(
        state,
        bytes,
        componentType,
        type,
        count,
        target,
        bounds = null
    ) {
        const bufferView = PcbAssemblyGltfWriter.#appendBufferView(
            state,
            bytes,
            target
        )
        const accessor = {
            bufferView,
            byteOffset: 0,
            componentType,
            count,
            type
        }

        if (bounds) {
            accessor.min = bounds.min
            accessor.max = bounds.max
        }

        state.accessors.push(accessor)
        return state.accessors.length - 1
    }

    /**
     * Adds one aligned buffer view to the document.
     * @param {object} state Writer state.
     * @param {Uint8Array} bytes Binary data.
     * @param {number | undefined} target Buffer target.
     * @returns {number}
     */
    static #appendBufferView(state, bytes, target) {
        const padding = PcbAssemblyGltfWriter.#paddingLength(state.byteLength)
        if (padding) {
            state.bufferParts.push(new Uint8Array(padding))
            state.byteLength += padding
        }

        const bufferView = {
            buffer: 0,
            byteOffset: state.byteLength,
            byteLength: bytes.byteLength
        }
        if (Number.isInteger(target)) {
            bufferView.target = target
        }
        state.bufferViews.push(bufferView)
        state.bufferParts.push(bytes)
        state.byteLength += bytes.byteLength
        return state.bufferViews.length - 1
    }

    /**
     * Resolves a material index for a face group.
     * @param {object} state Writer state.
     * @param {object} mesh Source mesh.
     * @param {string} textureKind Texture kind.
     * @param {{ uri: string } & import('./PcbAssemblyGltfTextures.mjs').TextureUse} picture Picture on the face, with an empty URI for none.
     * @returns {number}
     */
    static #materialIndex(state, mesh, textureKind, picture) {
        const textureIndex = picture.uri
            ? state.textures.index(picture.uri, picture)
            : null
        const meshColor = PcbAssemblyGltfWriter.#color(
            PcbAssemblyColor.baseColorOf(mesh),
            mesh?.opacity
        )
        // A viewer multiplies picture and color. The picture has its own.
        const color = picture.uri ? [1, 1, 1, meshColor[3]] : meshColor
        const key =
            color.join(',') +
            ':' +
            String(textureKind || 'solid') +
            ':' +
            textureIndex +
            ':' +
            JSON.stringify(mesh?.material || null)

        if (state.materialIndexes.has(key)) {
            return state.materialIndexes.get(key)
        }

        const pbr = {
            baseColorFactor: color,
            metallicFactor: 0,
            roughnessFactor: 0.72
        }
        if (picture.uri) {
            pbr.baseColorTexture = { index: textureIndex }
        }

        const material = {
            name: textureKind === 'solid' ? 'solid' : textureKind + '-texture',
            doubleSided: true,
            pbrMetallicRoughness: pbr
        }
        if (mesh?.material && typeof mesh.material === 'object') {
            material.extras = {
                sourceMaterial: mesh.material
            }
        }
        if (color[3] < 1) {
            material.alphaMode = 'BLEND'
        }
        state.materials.push(material)
        state.materialIndexes.set(key, state.materials.length - 1)
        return state.materials.length - 1
    }

    /**
     * Computes a source-space face normal.
     * @param {number[][]} vertices Source vertices.
     * @param {number[]} face Face vertex indexes.
     * @returns {number[]}
     */
    static #sourceFaceNormal(vertices, face) {
        const points = face.map((index) => vertices[index]).filter(Boolean)
        if (points.length < 3) {
            return [0, 0, 1]
        }

        return PcbAssemblyPolygonTriangulator.normal(points)
    }

    /**
     * Converts a source vertex to exported meters.
     * @param {number[]} vertex Source vertex in mils.
     * @returns {number[]}
     */
    static #exportedVertex(vertex) {
        return PcbAssemblyExportCoordinateFrame.vertexMilToMeters(
            vertex || [0, 0, 0]
        )
    }

    /**
     * Computes a normalized triangle normal.
     * @param {number[][]} points Triangle points.
     * @returns {number[]}
     */
    static #triangleNormal(points) {
        const a = points[0] || [0, 0, 0]
        const b = points[1] || [0, 0, 0]
        const c = points[2] || [0, 0, 0]
        const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
        const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
        const normal = [
            ab[1] * ac[2] - ab[2] * ac[1],
            ab[2] * ac[0] - ab[0] * ac[2],
            ab[0] * ac[1] - ab[1] * ac[0]
        ]
        const length = Math.hypot(normal[0], normal[1], normal[2]) || 1
        return normal.map((value) => value / length)
    }

    /**
     * Computes exported scene bounds.
     * @param {object[]} meshes Source meshes.
     * @returns {{ min?: number[], max?: number[] }}
     */
    static #sceneBounds(meshes) {
        const bounds = {
            min: [Infinity, Infinity, Infinity],
            max: [-Infinity, -Infinity, -Infinity]
        }
        meshes.forEach((mesh) => {
            PcbAssemblyGltfWriter.#array(mesh?.vertices).forEach((vertex) => {
                const point = PcbAssemblyGltfWriter.#exportedVertex(vertex)
                for (let index = 0; index < 3; index += 1) {
                    bounds.min[index] = Math.min(
                        bounds.min[index],
                        point[index]
                    )
                    bounds.max[index] = Math.max(
                        bounds.max[index],
                        point[index]
                    )
                }
            })
        })

        if (!bounds.min.every(Number.isFinite)) {
            return {}
        }
        return bounds
    }

    /**
     * Computes accessor min/max bounds.
     * @param {number[] | Float32Array} values Flat values.
     * @param {number} width Values per element.
     * @returns {{ min: number[], max: number[] }}
     */
    static #accessorBounds(values, width) {
        const min = Array.from({ length: width }, () => Infinity)
        const max = Array.from({ length: width }, () => -Infinity)

        for (let index = 0; index < values.length; index += width) {
            for (let offset = 0; offset < width; offset += 1) {
                const value = values[index + offset]
                min[offset] = Math.min(min[offset], value)
                max[offset] = Math.max(max[offset], value)
            }
        }

        return { min, max }
    }

    /**
     * Converts a mesh color into a GLTF color. Both count linear values.
     * @param {number[]} color Linear RGB or RGBA color.
     * @param {unknown} opacity Optional opacity override.
     * @returns {number[]}
     */
    static #color(color, opacity = undefined) {
        const rgb = [0, 1, 2].map((index) => {
            const value = Number(color[index])
            return Number.isFinite(value)
                ? Math.min(Math.max(value, 0), 1)
                : PcbAssemblyColor.DEFAULT[index]
        })
        return [...rgb, PcbAssemblyGltfWriter.#alpha(opacity, color[3])]
    }

    /**
     * Resolves a material alpha value.
     * @param {unknown} opacity Candidate opacity override.
     * @param {unknown} colorAlpha Candidate color alpha.
     * @returns {number}
     */
    static #alpha(opacity, colorAlpha) {
        for (const value of [opacity, colorAlpha]) {
            const number = Number(value)
            if (Number.isFinite(number)) {
                return Math.min(Math.max(number, 0), 1)
            }
        }
        return 1
    }

    /**
     * Converts float values into little-endian bytes.
     * @param {Float32Array} values Float values.
     * @returns {Uint8Array}
     */
    static #floatBytes(values) {
        const bytes = new Uint8Array(values.length * 4)
        const view = new DataView(bytes.buffer)
        values.forEach((value, index) => {
            view.setFloat32(index * 4, Number(value || 0), true)
        })
        return bytes
    }

    /**
     * Converts the corners of triangles into little-endian bytes.
     * @param {number[]} indexes Corners.
     * @param {boolean} isShort Whether two bytes per corner are enough.
     * @returns {Uint8Array}
     */
    static #indexBytes(indexes, isShort) {
        const size = isShort ? 2 : 4
        const bytes = new Uint8Array(indexes.length * size)
        const view = new DataView(bytes.buffer)
        indexes.forEach((value, index) => {
            if (isShort) view.setUint16(index * size, value, true)
            else view.setUint32(index * size, value, true)
        })
        return bytes
    }

    /**
     * Concatenates binary buffer parts.
     * @param {Uint8Array[]} parts Buffer parts.
     * @returns {Uint8Array}
     */
    static #concatBuffer(parts) {
        const total = parts.reduce((sum, part) => sum + part.byteLength, 0)
        const buffer = new Uint8Array(total)
        let offset = 0

        parts.forEach((part) => {
            buffer.set(part, offset)
            offset += part.byteLength
        })

        return buffer
    }

    /**
     * Writes a GLB wrapper around GLTF JSON and binary payload.
     * @param {object} gltf GLTF JSON.
     * @param {Uint8Array} binaryBuffer Binary payload.
     * @returns {Uint8Array}
     */
    static #writeGlb(gltf, binaryBuffer) {
        const jsonBytes = new TextEncoder().encode(JSON.stringify(gltf))
        const jsonPadding = PcbAssemblyGltfWriter.#paddingLength(
            jsonBytes.byteLength
        )
        const binPadding = PcbAssemblyGltfWriter.#paddingLength(
            binaryBuffer.byteLength
        )
        const jsonChunkLength = jsonBytes.byteLength + jsonPadding
        const binChunkLength = binaryBuffer.byteLength + binPadding
        const totalLength = 12 + 8 + jsonChunkLength + 8 + binChunkLength
        const glb = new Uint8Array(totalLength)
        const view = new DataView(glb.buffer)

        view.setUint32(0, GLB_MAGIC, true)
        view.setUint32(4, GLB_VERSION, true)
        view.setUint32(8, totalLength, true)
        view.setUint32(12, jsonChunkLength, true)
        view.setUint32(16, JSON_CHUNK_TYPE, true)
        glb.set(jsonBytes, 20)
        glb.fill(0x20, 20 + jsonBytes.byteLength, 20 + jsonChunkLength)

        const binHeaderOffset = 20 + jsonChunkLength
        view.setUint32(binHeaderOffset, binChunkLength, true)
        view.setUint32(binHeaderOffset + 4, BIN_CHUNK_TYPE, true)
        glb.set(binaryBuffer, binHeaderOffset + 8)

        return glb
    }

    /**
     * Computes 4-byte alignment padding.
     * @param {number} byteLength Current byte length.
     * @returns {number}
     */
    static #paddingLength(byteLength) {
        return (4 - (byteLength % 4)) % 4
    }

    /**
     * Normalizes a value to an array.
     * @param {unknown} value Candidate array.
     * @returns {any[]}
     */
    static #array(value) {
        return Array.isArray(value) ? value : []
    }

    /**
     * Rounds a place to a millionth of a millimeter, finer than the corners of
     * a file.
     * @param {number} meters Coordinate in meters.
     * @returns {number}
     */
    static #roundedPlace(meters) {
        // Zero has no sign in a file.
        return Math.round(meters * 1e9) / 1e9 || 0
    }

    /**
     * Builds a stable GLTF node or mesh name.
     * @param {unknown} value Candidate name.
     * @returns {string}
     */
    static #safeName(value) {
        return (
            String(value || 'mesh')
                .replace(/[^A-Za-z0-9_.-]+/gu, '_')
                .replace(/^_+|_+$/gu, '')
                .slice(0, 80) || 'mesh'
        )
    }
}
