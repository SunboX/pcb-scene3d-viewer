import assert from 'node:assert/strict'
import test from 'node:test'

import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMLLoader } from 'three/examples/jsm/loaders/VRMLLoader.js'

import { PcbAssemblyColor } from '../src/PcbAssemblyColor.mjs'
import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbAssemblyGltfWriter } from '../src/PcbAssemblyGltfWriter.mjs'
import { PcbAssemblyModelMeshLoader } from '../src/PcbAssemblyModelMeshLoader.mjs'
import { PcbAssemblyStepWriter } from '../src/PcbAssemblyStepWriter.mjs'
import { PcbAssemblyWrlWriter } from '../src/PcbAssemblyWrlWriter.mjs'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dExternalModelGroupLoader } from '../src/PcbScene3dExternalModelGroupLoader.mjs'
import { AssemblyExportFixtures } from './helpers/AssemblyExportFixtures.mjs'
import { ColoredModelFixtures as Models } from './helpers/ColoredModelFixtures.mjs'

const COLOR = '2266ee'
const CORNERS = ['ff0000', '00ff00', '204080', '808080']
const stepLoader = await Models.stepLoader()

/**
 * Lists the same body in one color for every way to state it.
 * @returns {Record<string, object>}
 */
function coloredModels() {
    return {
        STEP: Models.step(COLOR),
        WRL: Models.wrl(COLOR),
        OBJ: Models.obj({ material: COLOR }),
        OBJCORNERS: Models.obj({ corners: Array(4).fill(COLOR) }),
        GLTF: Models.gltf({ material: COLOR }),
        GLTFCORNERS: Models.gltf({ corners: Array(4).fill(COLOR) }),
        THREEMF: Models.threeMf([COLOR])
    }
}

/**
 * Exports a board that holds every model once, and a body of the board file.
 * @param {Record<string, object>} models Models by designator.
 * @param {object} [fields] Further fields of the scene.
 * @returns {Promise<object[]>} Meshes of the assembly.
 */
async function assembly(models, fields = {}) {
    const loader = new PcbAssemblyModelMeshLoader({ stepLoader })
    const { meshes, diagnostics } = await PcbAssemblyGeometryBuilder.build(
        AssemblyExportFixtures.scene({
            externalPlacements: Object.entries(models).map(
                ([designator, externalModel], index) => ({
                    designator,
                    positionMil: { x: index * 100, y: 0, z: 60 },
                    externalModel
                })
            ),
            ...fields
        }),
        { modelMeshLoader: (placement) => loader.loadPlacement(placement) }
    )
    assert.deepEqual(
        diagnostics.filter(({ severity }) => severity !== 'info'),
        []
    )

    return meshes
}

/**
 * Lists the colors that Three.js draws at the corners of an object.
 * @param {object} object Loaded object.
 * @returns {string[]} Different display colors, sorted.
 */
function drawnColors(object) {
    const colors = new Set()
    object.traverse((part) => {
        if (!part.isMesh) return
        const corners = part.geometry.getAttribute('color')
        for (const material of [part.material].flat()) {
            const count = corners && material.vertexColors ? corners.count : 1
            for (let index = 0; index < count; index += 1) {
                const color = material.color.clone()
                if (corners && material.vertexColors) {
                    color.multiply(
                        new THREE.Color().fromBufferAttribute(corners, index)
                    )
                }
                colors.add(color.getHexString())
            }
        }
    })

    return [...colors].sort()
}

/**
 * Writes meshes as GLB and reads them with the loader of Three.js.
 * @param {object[]} meshes Assembly meshes.
 * @returns {Promise<object>} Scene.
 */
async function reloadGlb(meshes) {
    const bytes = PcbAssemblyGltfWriter.write({ meshes, format: 'glb' })
    const { scene } = await new GLTFLoader().parseAsync(
        bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength
        ),
        ''
    )

    return scene
}

test('every model format keeps its color in exported GLB, WRL, and STEP files', async () => {
    const models = coloredModels()
    const meshes = await assembly(models, {
        staticBodyPlacements: [
            {
                designator: 'BODY',
                positionMil: { x: 0, y: 0, z: 0 },
                geometry: { kind: 'cylinder', radiusMil: 20, heightMil: 30 },
                bodyColor: { raw: parseInt(COLOR, 16) }
            }
        ]
    })
    const parts = meshes.filter(({ name }) => name.startsWith('component-'))
    const glb = await reloadGlb(parts)
    const wrl = new VRMLLoader().parse(
        PcbAssemblyWrlWriter.write({ meshes: parts }),
        ''
    )
    const step = PcbAssemblyStepWriter.write({ meshes: parts })
    const imported = await stepLoader.loadModel({
        name: 'board.step',
        payloadText: step
    })

    assert.equal(parts.length, Object.keys(models).length + 1)
    for (const { name } of parts) {
        assert.deepEqual(drawnColors(glb.getObjectByName(name)), [COLOR], name)
    }
    assert.deepEqual(drawnColors(wrl), [COLOR])
    assert.deepEqual(
        [
            ...new Set(
                imported.meshPayloads.map(({ color }) => Models.hex(color))
            )
        ],
        [COLOR]
    )
})

test('the 3D view draws models in the colors of the export', async () => {
    const models = {
        ...coloredModels(),
        PLAIN: Models.obj({}),
        BLEND: Models.obj({ corners: CORNERS }),
        TINTED: Models.obj({ material: 'c08040', corners: CORNERS })
    }
    // The 3MF loader of Three.js needs the DOM of a browser.
    delete models.THREEMF
    const glb = await reloadGlb(await assembly(models))

    for (const [designator, model] of Object.entries(models)) {
        const shown = await PcbScene3dExternalModelGroupLoader.load(
            THREE,
            model,
            stepLoader,
            '',
            { createVrmlLoader: () => new VRMLLoader() }
        )
        assert.deepEqual(
            drawnColors(shown),
            drawnColors(glb.getObjectByName('component-' + designator)),
            designator
        )
    }
})

test('colors of vertices are not darkened by their own mean', async () => {
    const meshes = await assembly({
        OBJ: Models.obj({ corners: CORNERS }),
        GLTF: Models.gltf({ corners: CORNERS }),
        THREEMF: Models.threeMf(CORNERS)
    })
    const parts = meshes.filter(({ name }) => name.startsWith('component-'))
    const glb = await reloadGlb(parts)

    assert.equal(parts.length, 3)
    for (const part of parts) {
        assert.deepEqual(
            drawnColors(glb.getObjectByName(part.name)),
            [...CORNERS].sort(),
            part.name
        )
    }

    // Every vertex of the wedge belongs to three faces, so all count the same.
    const linear = CORNERS.map((hex) =>
        PcbAssemblyColor.fromDisplay(Models.channels(hex))
    )
    const mean = Models.hex(
        [0, 1, 2].map(
            (channel) =>
                linear.reduce((sum, color) => sum + color[channel], 0) / 4
        )
    )
    assert.deepEqual(
        drawnColors(
            new VRMLLoader().parse(
                PcbAssemblyWrlWriter.write({ meshes: parts }),
                ''
            )
        ),
        [mean]
    )
})

test('OBJ groups without colored vertices keep the default color', async () => {
    const model = Models.obj({ corners: ['ff0000', 'ff0000', 'ff0000'] })
    const [colored, plain] = await new PcbAssemblyModelMeshLoader({
        stepLoader
    }).loadPlacement({
        externalModel: {
            ...model,
            payloadText: `${model.payloadText}
v 5 0 0
v 6 0 0
v 5 1 0
usemtl other
f 5 6 7`
        }
    })

    assert.deepEqual(PcbAssemblyColor.baseColorOf(colored), [1, 1, 1])
    assert.equal(plain.vertexColors, undefined)
    assert.deepEqual(
        PcbAssemblyColor.baseColorOf(plain),
        PcbAssemblyColor.DEFAULT
    )
})

test('glTF materials without a color are white', async () => {
    const [mesh] = await new PcbAssemblyModelMeshLoader({
        stepLoader
    }).loadPlacement({ externalModel: Models.gltf({}) })

    assert.deepEqual(mesh.color, [1, 1, 1])
})

test('board and copper keep their display colors in GLB files', async () => {
    const meshes = await assembly({})
    const glb = await reloadGlb(meshes)
    const copper = meshes.find(({ name }) => /pad/u.test(name))

    assert.deepEqual(drawnColors(glb.getObjectByName('board')), ['0d522e'])
    assert.deepEqual(drawnColors(glb.getObjectByName(copper.name)), ['d99e1f'])
})

test('display colors survive the way into linear values and back', () => {
    for (let value = 0; value < 256; value += 1) {
        const [linear] = PcbAssemblyColor.fromDisplay([value / 255])
        const [display] = PcbAssemblyColor.toDisplay([linear])

        assert.ok(Math.abs(display * 255 - value) < 1e-3)
    }
    assert.deepEqual(
        PcbAssemblyColor.fromDisplay([0, 1, 1, 0.5]),
        [0, 1, 1, 0.5]
    )
    assert.deepEqual(PcbAssemblyColor.toDisplay([0, 1, 1, 0.5]).at(-1), 0.5)
})

test('every exported board has the solder mask color of its file', async () => {
    const masks = ['#17396b', 'black', undefined]
    const scene = PcbScene3dCircuitJsonAdapter.build(
        masks.map((mask, index) => ({
            type: 'pcb_board',
            pcb_board_id: 'board_' + index,
            width: 10,
            height: 10,
            thickness: 1.6,
            center: { x: 12 * index, y: 0 },
            solder_mask_color: mask
        }))
    )
    const boards = async (boardColors) =>
        (
            await PcbAssemblyGeometryBuilder.build(scene, { boardColors })
        ).meshes.filter(({ name }) => /^board-\d+$/u.test(name))
    const meshes = await boards()
    const glb = await reloadGlb(meshes)
    const wrl = new VRMLLoader().parse(
        PcbAssemblyWrlWriter.write({ meshes }),
        ''
    )
    const step = await stepLoader.loadModel({
        name: 'boards.step',
        payloadText: PcbAssemblyStepWriter.write({ meshes })
    })
    const colors = ['17396b', '000000', '0d522e']

    assert.deepEqual(
        meshes.map(({ name }) => drawnColors(glb.getObjectByName(name))),
        colors.map((color) => [color])
    )
    assert.deepEqual(drawnColors(wrl), [...colors].sort())
    assert.deepEqual(
        [
            ...new Set(step.meshPayloads.map(({ color }) => Models.hex(color)))
        ].sort(),
        [...colors].sort()
    )

    // A color chosen for the display wins on all of them.
    for (const { color } of await boards({ surfaceColor: 0xff0000 })) {
        assert.deepEqual(color, [1, 0, 0])
    }
})
