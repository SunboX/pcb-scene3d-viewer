import { VRMLLoader } from 'three/examples/jsm/loaders/VRMLLoader.js'
import * as THREE from 'three'

import { PcbAssemblyGeometryBuilder } from '../../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbAssemblyModelMeshLoader } from '../../src/PcbAssemblyModelMeshLoader.mjs'
import { PcbScene3dExternalModels } from '../../src/PcbScene3dExternalModels.mjs'
import { PcbScene3dRuntime } from '../../src/PcbScene3dRuntime.mjs'

const MILS_PER_INCH_TENTH = 100

/**
 * Builds made-up models and boards that differ from their mirror image, and
 * reads them back from the 3D view and from the exported assembly.
 */
export class AssemblyExportFixtures {
    /**
     * Writes a wedge of three different edges as VRML, in tenths of an inch. Its
     * right angle stands on the origin.
     * @returns {string}
     */
    static wedgeText() {
        return `#VRML V2.0 utf8
Shape {
  appearance Appearance { material Material { diffuseColor 0.8 0.1 0.2 } }
  geometry IndexedFaceSet {
    coord Coordinate { point [ 0 0 0, 3 0 0, 0 1 0, 0 0 2 ] }
    coordIndex [ 0, 2, 1, -1, 0, 1, 3, -1, 0, 3, 2, -1, 1, 2, 3, -1 ]
  }
}
`
    }

    /**
     * Builds the VRML model of the wedge as scenes hold it.
     * @returns {object}
     */
    static wedgeModel() {
        return {
            name: 'wedge.wrl',
            format: 'wrl',
            payloadText: AssemblyExportFixtures.wedgeText()
        }
    }

    /**
     * Builds the transform that states the unit of the wedge.
     * @param {object} [transform] Further fields of the transform.
     * @returns {object}
     */
    static wedgeTransform(transform = {}) {
        const scale = MILS_PER_INCH_TENTH

        return { scale: { x: scale, y: scale, z: scale }, ...transform }
    }

    /**
     * Builds a board of 2000 by 1000 mils around the origin with one pad in the
     * corner of low coordinates.
     * @param {object} [fields] Further fields of the scene.
     * @returns {object}
     */
    static scene(fields = {}) {
        const layers = { tracks: [], arcs: [], fills: [], texts: [] }

        return {
            board: {
                widthMil: 2000,
                heightMil: 1000,
                thicknessMil: 60,
                centerX: 0,
                centerY: 0,
                segments: [
                    { type: 'line', x1: -1000, y1: -500, x2: 1000, y2: -500 },
                    { type: 'line', x1: 1000, y1: -500, x2: 1000, y2: 500 },
                    { type: 'line', x1: 1000, y1: 500, x2: -1000, y2: 500 },
                    { type: 'line', x1: -1000, y1: 500, x2: -1000, y2: -500 }
                ]
            },
            detail: {
                ...layers,
                polygons: [],
                pads: [
                    {
                        x: -800,
                        y: -400,
                        sizeTopX: 100,
                        sizeTopY: 60,
                        shapeTop: 2
                    }
                ],
                vias: [],
                copperTexts: [],
                silkscreen: { top: layers, bottom: layers }
            },
            components: [],
            externalPlacements: [],
            ...fields
        }
    }

    /**
     * Exports a scene and returns its meshes.
     * @param {object} sceneDescription Scene description.
     * @returns {Promise<{ meshes: object[], diagnostics: object[] }>}
     */
    static export(sceneDescription) {
        const loader = new PcbAssemblyModelMeshLoader({ stepLoader: {} })

        return PcbAssemblyGeometryBuilder.build(sceneDescription, {
            modelMeshLoader: (placement) => loader.loadPlacement(placement)
        })
    }

    /**
     * Lists the vertices that a scene shows in the 3D view, seen with `y` up.
     * @param {object} sceneDescription Scene description.
     * @returns {Promise<number[][]>}
     */
    static async shownVertices(sceneDescription) {
        const modelViewScale = PcbScene3dRuntime.resolveViewScale(
            'isometric',
            sceneDescription
        )
        const externalModelsGroup = new THREE.Group()
        await PcbScene3dExternalModels.loadIntoScene({
            three: THREE,
            sceneDescription,
            externalModelsGroup,
            modelViewScale,
            modelLoaderOptions: { createVrmlLoader: () => new VRMLLoader() }
        })
        const board = new THREE.Group()
        const { x, y, z } = modelViewScale
        board.scale.set(x, y, z)
        board.add(externalModelsGroup)
        board.updateMatrixWorld(true)
        const vertices = []
        externalModelsGroup.traverse((part) => {
            const positions = part.geometry?.attributes?.position
            for (let index = 0; index < (positions?.count || 0); index += 1) {
                vertices.push(
                    new THREE.Vector3()
                        .fromBufferAttribute(positions, index)
                        .applyMatrix4(part.matrixWorld)
                        .toArray()
                )
            }
        })
        return vertices
    }

    /**
     * Returns the different vertices of a list, rounded and sorted.
     * @param {number[][]} vertices Vertices.
     * @returns {string[]}
     */
    static distinct(vertices) {
        const texts = vertices.map((vertex) =>
            vertex.map((value) => String(Math.round(value) || 0))
        )
        return [...new Set(texts.map((vertex) => vertex.join(' ')))].sort()
    }

    /**
     * Measures the volume that the faces of a mesh enclose. It is negative when
     * the faces point inwards, as in a mirror image.
     * @param {{ vertices: number[][], faces: number[][] }} mesh Mesh.
     * @returns {number}
     */
    static volume({ vertices, faces }) {
        let volume = 0
        for (const face of faces) {
            for (let index = 2; index < face.length; index += 1) {
                const [a, b, c] = [face[0], face[index - 1], face[index]].map(
                    (corner) => vertices[corner]
                )
                volume +=
                    (a[0] * (b[1] * c[2] - b[2] * c[1]) +
                        a[1] * (b[2] * c[0] - b[0] * c[2]) +
                        a[2] * (b[0] * c[1] - b[1] * c[0])) /
                    6
            }
        }
        return volume
    }
}
