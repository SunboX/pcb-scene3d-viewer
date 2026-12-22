import assert from 'node:assert/strict'
import test from 'node:test'

import * as THREE from 'three'
import { VRMLLoader } from 'three/examples/jsm/loaders/VRMLLoader.js'

import { PcbAssemblyModelMeshLoader } from '../src/PcbAssemblyModelMeshLoader.mjs'
import { AssemblyExportFixtures as Fixtures } from './helpers/AssemblyExportFixtures.mjs'

const SHAPE = Fixtures.wedgeText().replace(/^#VRML[^\n]*\n/u, '')

/**
 * Loads VRML text as the assembly export does.
 * @param {string} body Nodes of the file.
 * @returns {Promise<object[]>}
 */
function load(body) {
    return new PcbAssemblyModelMeshLoader({ stepLoader: {} }).loadPlacement({
        externalModel: {
            name: 'body.wrl',
            format: 'wrl',
            payloadText: '#VRML V2.0 utf8\n' + body
        }
    })
}

/**
 * Lists the vertices that the loader of the 3D view finds.
 * @param {string} body Nodes of the file.
 * @returns {number[][]}
 */
function shown(body) {
    const scene = new VRMLLoader().parse('#VRML V2.0 utf8\n' + body, '')
    const vertices = []
    scene.updateMatrixWorld(true)
    scene.traverse((part) => {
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
 * Returns the different vertices in hundredths, so that small models compare.
 * @param {number[][]} vertices Vertices.
 * @returns {string[]}
 */
function distinct(vertices) {
    return Fixtures.distinct(
        vertices.map((vertex) => vertex.map((value) => value * 100))
    )
}

const NODES = [
    ['a translation', `Transform { translation 5 -2 1 children [ ${SHAPE} ] }`],
    [
        'a rotation around a slanted axis',
        `Transform { rotation 1 2 3 0.7 children ${SHAPE} }`
    ],
    [
        'nested nodes',
        `Transform { translation 1 0 0 rotation 0 0 1 1.5707963 children [
           Group { children [ Transform { scale 2 2 2 translation 0 3 0
             children [ ${SHAPE} ] } ] } ${SHAPE} ] }`
    ],
    ['a mirroring scale', `Transform { scale -1 1 1 children [ ${SHAPE} ] }`],
    [
        'a shape that is used twice',
        `DEF Body ${SHAPE} Transform { translation 0 0 4 children [ USE Body ] }`
    ]
]

for (const [title, body] of NODES) {
    test(`VRML models keep the place their file gives: ${title}`, async () => {
        const meshes = await load(body)

        assert.deepEqual(
            distinct(meshes.flatMap(({ vertices }) => vertices)),
            distinct(shown(body))
        )
        for (const mesh of meshes) assert.ok(Fixtures.volume(mesh) > 0)
    })
}

test('VRML nodes scale and turn around their center', async () => {
    const [scaled] = await load(
        `Transform { center 1 2 3 scale 2 1 0.5 children [ ${SHAPE} ] }`
    )
    const [turned] = await load(
        `Transform { center 1 0 0 rotation 0 0 1 3.14159265
           children [ ${SHAPE} ] }`
    )

    assert.deepEqual(distinct(scaled.vertices), [
        '-100 0 150',
        '-100 0 250',
        '-100 100 150',
        '500 0 150'
    ])
    assert.deepEqual(distinct(turned.vertices), [
        '-100 0 0',
        '200 -100 0',
        '200 0 0',
        '200 0 200'
    ])
})

test('VRML scales follow their own orientation', async () => {
    // A quarter turn of the axes lets the scale along x act along y.
    const [mesh] = await load(
        `Transform { scaleOrientation 0 0 1 1.5707963 scale 3 1 1
           children [ ${SHAPE} ] }`
    )

    assert.deepEqual(distinct(mesh.vertices), [
        '0 0 0',
        '0 0 200',
        '0 300 0',
        '300 0 0'
    ])
})

test('VRML models hold only what the file shows', async () => {
    const moved = `Transform { translation 9 0 0 children [ ${SHAPE} ] }`

    for (const [body, count] of [
        [`Switch { whichChoice 1 choice [ ${SHAPE} ${moved} ] }`, 1],
        [`LOD { range [ 10 ] level [ ${moved} ${SHAPE} ] }`, 1],
        [`Switch { choice [ ${SHAPE} ] } ${moved}`, 1]
    ]) {
        const meshes = await load(body)

        assert.equal(meshes.length, count)
        assert.equal(Math.min(...meshes[0].vertices.map(([x]) => x)), 9)
    }
})

test('VRML faces that run clockwise are turned round', async () => {
    const [mesh] = await load(
        SHAPE.replace('coord Coord', 'ccw FALSE coord Coord')
    )

    assert.ok(Fixtures.volume(mesh) < 0)
})

test('VRML shapes that share their points hold their own ones', async () => {
    const meshes = await load(`
        Shape { geometry IndexedFaceSet {
          coord DEF Points Coordinate { point [ 0 0 0 1 0 0 0 1 0 0 0 1 ] }
          coordIndex [ 0 1 2 -1 ] } }
        Shape { geometry IndexedFaceSet { coord USE Points
          coordIndex [ 0, 1, 3 ] } }`)

    assert.deepEqual(
        meshes.map(({ vertices }) => vertices.length),
        [3, 3]
    )
    assert.deepEqual(meshes[1].vertices[2], [0, 0, 1])
})

test('VRML comments, texts, and materials are read as the format defines', async () => {
    const [mesh, plain] = await load(`
        # } Transform { translation 100 0 0 children [
        WorldInfo { title "a } brace, a \\" quote and a # sign" }
        NavigationInfo { type [ "EXAMINE", "ANY" ] headlight TRUE }
        Shape {
          appearance Appearance {
            material DEF Red Material { diffuseColor 1 0 0 transparency 0.25 }
          }
          geometry IndexedFaceSet {
            coord Coordinate { point [ 0 0 0, # first corner
              1e0 0 0, 0 .5 0 ] }
            coordIndex [ 0,1,2,-1 ]
          }
        }
        Shape { geometry IndexedFaceSet {
          coord Coordinate { point [ 0 0 0 1 0 0 0 1 0 ] }
          coordIndex [ 0 1 2 -1 ] } }`)

    assert.deepEqual(mesh.vertices, [
        [0, 0, 0],
        [1, 0, 0],
        [0, 0.5, 0]
    ])
    assert.deepEqual(mesh.color, [1, 0, 0])
    assert.equal(mesh.opacity, 0.75)
    assert.equal(plain.color, undefined)
})

test('VRML files without faces are reported', async () => {
    for (const body of ['', 'Transform { children [ ] }', 'Shape { geometry']) {
        await assert.rejects(load(body), /No IndexedFaceSet geometry/u)
    }
})
