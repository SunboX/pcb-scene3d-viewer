import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

import { PcbAssemblyColor } from '../../src/PcbAssemblyColor.mjs'
import { PcbAssemblyMeshUtils } from '../../src/PcbAssemblyMeshUtils.mjs'
import { PcbAssemblyStepWriter } from '../../src/PcbAssemblyStepWriter.mjs'
import { PcbScene3dStepLoader } from '../../src/PcbScene3dStepLoader.mjs'
import { ThreeMfFixtures } from './ThreeMfFixtures.mjs'

const MATERIAL_LIBRARY = 'body.mtl'
const POINTS = [
    [0, 0, 0],
    [3, 0, 0],
    [0, 1, 0],
    [0, 0, 2]
]
const FACES = [
    [0, 2, 1],
    [0, 1, 3],
    [0, 3, 2],
    [1, 2, 3]
]

/**
 * Writes one made-up body in the same color as all model formats. The files
 * state the color in the way of their format.
 */
export class ColoredModelFixtures {
    /**
     * Splits a color such as `2266ee` into channels from 0 to 1.
     * @param {string} hex Display color.
     * @returns {number[]}
     */
    static channels(hex) {
        return hex.match(/../gu).map((channel) => parseInt(channel, 16) / 255)
    }

    /**
     * Joins linear channels to a display color such as `2266ee`.
     * @param {number[]} color Linear RGB color.
     * @returns {string}
     */
    static hex(color) {
        return PcbAssemblyColor.toDisplay(color.slice(0, 3))
            .map((value) =>
                Math.round(value * 255)
                    .toString(16)
                    .padStart(2, '0')
            )
            .join('')
    }

    /**
     * Writes a STEP file. STEP states display colors.
     * @param {string} hex Display color.
     * @returns {object}
     */
    static step(hex) {
        const text = PcbAssemblyStepWriter.write({
            name: 'body',
            meshes: [
                PcbAssemblyMeshUtils.box('body', {
                    width: 100,
                    depth: 60,
                    height: 40
                })
            ]
        }).replaceAll(
            /COLOUR_RGB\('',[^)]*\)/gu,
            `COLOUR_RGB('',${ColoredModelFixtures.channels(hex)
                .map((value) => value.toFixed(6))
                .join(',')})`
        )

        return { name: 'body.step', format: 'step', payloadText: text }
    }

    /**
     * Writes a VRML file.
     * @param {string} hex Display color.
     * @returns {object}
     */
    static wrl(hex) {
        return {
            name: 'body.wrl',
            format: 'wrl',
            payloadText: `#VRML V2.0 utf8
Shape {
  appearance Appearance { material Material { diffuseColor ${ColoredModelFixtures.channels(hex).join(' ')} } }
  geometry IndexedFaceSet {
    coord Coordinate { point [ ${POINTS.map((point) => point.join(' ')).join(', ')} ] }
    coordIndex [ ${FACES.map((face) => face.join(', ') + ', -1').join(', ')} ]
  }
}
`
        }
    }

    /**
     * Writes an OBJ file.
     * @param {{ material?: string, corners?: (string | null)[] }} colors Color of the material and colors of the four vertices.
     * @returns {object}
     */
    static obj({ material = '', corners = [] }) {
        const lines = POINTS.map((point, index) =>
            [
                'v',
                ...point,
                ...(corners[index]
                    ? ColoredModelFixtures.channels(corners[index])
                    : [])
            ].join(' ')
        )

        return {
            name: 'body.obj',
            format: 'obj',
            payloadText: [
                ...(material ? ['mtllib ' + MATERIAL_LIBRARY] : []),
                ...lines,
                ...(material ? ['usemtl body'] : []),
                ...FACES.map(
                    (face) => 'f ' + face.map((index) => index + 1).join(' ')
                )
            ].join('\n'),
            resources: [
                {
                    name: MATERIAL_LIBRARY,
                    payloadText:
                        'newmtl body\nKd ' +
                        ColoredModelFixtures.channels(
                            material || 'ffffff'
                        ).join(' ')
                }
            ]
        }
    }

    /**
     * Writes a glTF file. glTF states linear colors.
     * @param {{ material?: string, corners?: string[] }} colors Color of the material and colors of the four vertices.
     * @returns {object}
     */
    static gltf({ material = '', corners = [] }) {
        const linear = (hex) =>
            PcbAssemblyColor.fromDisplay(ColoredModelFixtures.channels(hex))
        const positions = FACES.flat().flatMap((index) =>
            POINTS[index].map((value) => value / 1000)
        )
        const colors = corners.length
            ? FACES.flat().flatMap((index) => linear(corners[index]))
            : []
        const buffer = Buffer.from(
            new Float32Array([...positions, ...colors]).buffer
        )
        const count = FACES.length * 3
        const accessor = { componentType: 5126, count, type: 'VEC3' }

        return {
            name: 'body.gltf',
            format: 'gltf',
            payloadText: JSON.stringify({
                asset: { version: '2.0' },
                scene: 0,
                scenes: [{ nodes: [0] }],
                nodes: [{ mesh: 0 }],
                materials: [
                    {
                        pbrMetallicRoughness: material
                            ? { baseColorFactor: [...linear(material), 1] }
                            : {}
                    }
                ],
                meshes: [
                    {
                        primitives: [
                            {
                                material: 0,
                                attributes: {
                                    POSITION: 0,
                                    ...(colors.length ? { COLOR_0: 1 } : {})
                                }
                            }
                        ]
                    }
                ],
                buffers: [
                    {
                        byteLength: buffer.byteLength,
                        uri:
                            'data:application/octet-stream;base64,' +
                            buffer.toString('base64')
                    }
                ],
                bufferViews: [
                    {
                        buffer: 0,
                        byteOffset: 0,
                        byteLength: buffer.byteLength
                    }
                ],
                accessors: [
                    { ...accessor, bufferView: 0, byteOffset: 0 },
                    ...(colors.length
                        ? [
                              {
                                  ...accessor,
                                  bufferView: 0,
                                  byteOffset: positions.length * 4
                              }
                          ]
                        : [])
                ]
            })
        }
    }

    /**
     * Writes a 3MF file.
     * @param {string[]} corners One color, or the colors of the four vertices.
     * @returns {object}
     */
    static threeMf(corners) {
        const colors = corners
            .map((hex) => `<m:color color="#${hex}"/>`)
            .join('')
        const fields = FACES.map(([a, b, c]) =>
            corners.length > 1 ? `pid="5" p1="${a}" p2="${b}" p3="${c}"` : ''
        )

        return {
            name: 'body.3mf',
            format: '3mf',
            payloadBytes: ThreeMfFixtures.pack(
                ThreeMfFixtures.part(
                    `<m:colorgroup id="5">${colors}</m:colorgroup>` +
                        '<object id="1" type="model" pid="5" pindex="0">' +
                        `${ThreeMfFixtures.wedgeMesh(fields)}</object>`,
                    '<item objectid="1"/>'
                )
            )
        }
    }

    /**
     * Creates a STEP loader that reads files with OpenCascade.
     * @returns {Promise<PcbScene3dStepLoader>}
     */
    static async stepLoader() {
        const entry = createRequire(import.meta.url).resolve(
            '@sunbox/occt-import-js'
        )
        const { default: create } = await import(pathToFileURL(entry).href)
        const wasmBinary = await readFile(entry.replace(/\.js$/u, '.wasm'))
        const importer = await create({ wasmBinary })

        return new PcbScene3dStepLoader({
            importerLoader: async () => importer,
            stepWorkerFactory: null
        })
    }
}
