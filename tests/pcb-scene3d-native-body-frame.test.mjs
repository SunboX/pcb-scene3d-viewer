import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dExternalModels } from '../src/PcbScene3dExternalModels.mjs'
import { PcbScene3dStaticBodyFactory } from '../src/PcbScene3dStaticBodyFactory.mjs'
import { PcbScene3dExternalPlacementDefaults } from '../src/PcbScene3dExternalPlacementDefaults.mjs'

test('an authored STEP origin keeps asymmetric coordinates and a signed insertion depth', async () => {
    const placement = {
        designator: 'A1',
        mountSide: 'top',
        positionMil: { x: 50, y: 80, z: 10 },
        modelTransform: { rotationDeg: { x: -90 }, dzMil: -6 },
        externalModel: {
            origin: 'embedded',
            name: 'shape.step',
            format: 'step',
            preserveSourceOrigin: true,
            preparedMeshPayloads: [
                {
                    name: 'shape',
                    positions: [
                        0.1, 0, -0.03, 0.102, 0.04, -0.03, 0.1, 0.04, -0.025
                    ],
                    indices: [0, 1, 2],
                    normals: [],
                    faceColors: []
                }
            ]
        }
    }
    const sceneDescription = PcbScene3dExternalPlacementDefaults.apply({
        sourceFormat: 'altium',
        externalPlacements: [placement]
    })
    const root = new THREE.Group()
    const diagnostics = await PcbScene3dExternalModels.loadIntoScene({
        three: THREE,
        sceneDescription,
        externalModelsGroup: root
    })
    assert.deepEqual(diagnostics, [])
    const bounds = new THREE.Box3().setFromObject(root)
    assert.ok(bounds.min.distanceTo(new THREE.Vector3(150, 50, 4)) < 0.001)
    assert.ok(bounds.max.distanceTo(new THREE.Vector3(152, 55, 44)) < 0.001)
})

test('round primitives follow the board normal even when the center crosses the opposite face', () => {
    for (const kind of ['cylinder', 'cone']) {
        const { rootGroup } = PcbScene3dStaticBodyFactory.build(THREE, {
            designator: 'A2',
            mountSide: 'top',
            positionMil: { x: 4, y: 8, z: -2 },
            geometry: { kind, radiusMil: 2, heightMil: 18 }
        })
        const bounds = new THREE.Box3().setFromObject(rootGroup)
        assert.ok(bounds.min.distanceTo(new THREE.Vector3(2, 6, -11)) < 0.001)
        assert.ok(bounds.max.distanceTo(new THREE.Vector3(6, 10, 7)) < 0.001)
    }
})

test('a tilted underside model extends inward from its off-center board anchor', async () => {
    const placement = {
        designator: 'A3',
        mountSide: 'bottom',
        positionMil: { x: 50, y: 80, z: -10 },
        modelTransform: { rotationDeg: { x: 0, y: 90, z: 90 }, dzMil: -6 },
        sourceFrameScale: { x: 1, y: -1, z: 1 },
        externalModel: {
            origin: 'embedded',
            name: 'shell.step',
            format: 'step',
            preserveSourceOrigin: true,
            preparedMeshPayloads: [
                {
                    name: 'shell',
                    positions: [
                        0.004, 0.01, -0.03, 0.01, 0.02, -0.018, -0.002, 0.015,
                        -0.042
                    ],
                    indices: [0, 1, 2],
                    normals: [],
                    faceColors: []
                }
            ]
        }
    }
    const root = new THREE.Group()
    const diagnostics = await PcbScene3dExternalModels.loadIntoScene({
        three: THREE,
        sceneDescription: {
            sourceFormat: 'altium',
            externalPlacements: [placement]
        },
        externalModelsGroup: root
    })
    assert.deepEqual(diagnostics, [])
    const bounds = new THREE.Box3().setFromObject(root)
    assert.ok(bounds.min.distanceTo(new THREE.Vector3(60, 38, -14)) < 0.001)
    assert.ok(bounds.max.distanceTo(new THREE.Vector3(70, 62, -2)) < 0.001)
})
