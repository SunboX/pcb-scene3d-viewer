import assert from 'node:assert/strict'
import test from 'node:test'

import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import { PcbAssemblyGltfWriter } from '../src/PcbAssemblyGltfWriter.mjs'
import { PcbAssemblyMeshUtils } from '../src/PcbAssemblyMeshUtils.mjs'
import { PcbAssemblyModelMeshLoader } from '../src/PcbAssemblyModelMeshLoader.mjs'
import { AssemblyExportFixtures as Fixtures } from './helpers/AssemblyExportFixtures.mjs'

const MIL_TO_METERS = 0.0254 / 1000

/**
 * Writes one box of 2000 by 1000 by 60 mils, 500 mils off the origin.
 * @param {object} [options] Further options.
 * @returns {Uint8Array}
 */
function boxGlb(options = {}) {
    return PcbAssemblyGltfWriter.write({
        name: 'box',
        format: 'glb',
        meshes: [
            PcbAssemblyMeshUtils.box('box', {
                x: 0,
                y: 500,
                z: 0,
                width: 2000,
                depth: 1000,
                height: 60
            })
        ],
        ...options
    })
}

/**
 * Reads a GLB with the loader of Three.js, as other programs would.
 * @param {Uint8Array} bytes GLB bytes.
 * @returns {Promise<object>}
 */
function parse(bytes) {
    return new GLTFLoader().parseAsync(
        bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength
        ),
        ''
    )
}

test('exported glTF files count in meters with y up', async () => {
    const { scene } = await parse(boxGlb())
    const { min, max } = new THREE.Box3().setFromObject(scene)
    const mils = (vector) =>
        vector.toArray().map((value) => Math.round(value / MIL_TO_METERS))

    assert.deepEqual(mils(min), [-1000, -30, -1000])
    assert.deepEqual(mils(max), [1000, 30, 0])
})

test('the camera of exported glTF files stands clear of the board', async () => {
    for (const sceneCameraPreset of [undefined, 'top']) {
        const { scene, cameras } = await parse(
            boxGlb({ includeSceneMetadata: true, sceneCameraPreset })
        )
        const [camera] = cameras
        scene.updateMatrixWorld(true)
        const box = new THREE.Box3().setFromObject(scene.getObjectByName('box'))
        const distance = camera
            .getWorldPosition(new THREE.Vector3())
            .distanceTo(box.getCenter(new THREE.Vector3()))
        const size = box.getSize(new THREE.Vector3()).length()

        assert.ok(distance > size / 2 && distance < size * 5, `${distance}`)
        assert.ok(camera.near < distance - size / 2)
        assert.ok(camera.far > distance + size / 2)
    }
})

test('glTF models are read in the size and direction they were written', async () => {
    const source = PcbAssemblyMeshUtils.box('box', {
        x: 40,
        y: 300,
        z: 20,
        width: 200,
        depth: 100,
        height: 60
    })
    for (const format of ['glb', 'gltf']) {
        const written = PcbAssemblyGltfWriter.write({
            name: 'box',
            format,
            meshes: [source]
        })
        const [mesh] = await new PcbAssemblyModelMeshLoader({
            stepLoader: {}
        }).loadPlacement({
            externalModel: {
                format,
                name: 'box.' + format,
                ...(format === 'glb'
                    ? { payloadBytes: written }
                    : { payloadText: JSON.stringify(written) })
            }
        })

        assert.deepEqual(
            Fixtures.distinct(mesh.vertices),
            Fixtures.distinct(source.vertices)
        )
        assert.ok(Fixtures.volume(mesh) > 0)
    }
})
