import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dExternalModels } from '../src/PcbScene3dExternalModels.mjs'

/** Builds a solid in the inch coordinates of a prepared STEP payload. */
function solid(x, z, width) {
    const box = new THREE.BoxGeometry(width, 10, 12)
        .translate(x, 0, z + 6)
        .scale(0.001, 0.001, 0.001)
    return {
        positions: box.attributes.position.array,
        normals: box.attributes.normal.array,
        indices: box.index.array,
        color: new THREE.Color(0x28272a).toArray()
    }
}

/** Creates two end caps on exposed pads with a raised body between them. */
function sample() {
    const board = { centerX: 365, centerY: 217, thicknessMil: 60 }
    const externalModel = {
        format: 'step',
        name: 'part.step',
        preserveSourceOrigin: true,
        preparedMeshPayloads: [
            solid(-20, 0, 10),
            solid(0, 6, 30),
            solid(20, 0, 10)
        ]
    }
    const placement = {
        designator: 'A1',
        mountSide: 'top',
        positionMil: { x: 80, y: -40, z: 30 },
        externalModel
    }
    const pads = [-20, 20].map((offset) => ({
        componentIndex: 0,
        x: board.centerX + placement.positionMil.x + offset,
        y: board.centerY + placement.positionMil.y,
        sizeTopX: 22,
        sizeTopY: 18,
        shapeTop: 2,
        hasTopSolderMaskOpening: true
    }))
    return {
        board,
        components: [{ designator: 'A1', componentIndex: 0 }],
        externalPlacements: [placement],
        detail: { pads }
    }
}

/** Collects the separate placement and solder outputs of the public loader. */
async function load(
    sceneDescription,
    modelLoaderOptions,
    externalModelsGroup = new THREE.Group()
) {
    externalModelsGroup.scale.set(-1, 1, 1)
    const results = new Map()
    const diagnostics = await PcbScene3dExternalModels.loadIntoScene({
        three: THREE,
        sceneDescription,
        externalModelsGroup,
        modelLoaderOptions,
        /** Records the callback values before any renderer post-processing. */
        onPlacementGroup(placement, root, solder) {
            results.set(placement.designator, { root, solder })
        }
    })
    assert.deepEqual(diagnostics, [])
    assert.equal(results.size, sceneDescription.externalPlacements.length)
    return results
}

test('one shared model yields independent board-space joints on both mounted faces', async () => {
    const scene = sample()
    scene.externalPlacements.push({
        ...scene.externalPlacements[0],
        designator: 'A2',
        componentIndex: 1,
        mountSide: 'bottom',
        positionMil: { x: -80, y: 40, z: -30 },
        rotationDeg: 90
    })
    for (const offset of [-20, 20]) {
        scene.detail.pads.push({
            componentIndex: 1,
            x: scene.board.centerX - 80,
            y: scene.board.centerY + 40 + offset,
            sizeBottomX: 22,
            sizeBottomY: 18,
            shapeBottom: 2,
            rotation: 90,
            hasBottomSolderMaskOpening: true
        })
    }
    const results = await load(scene)
    const top = results.get('A1')
    const bottom = results.get('A2')
    for (const { root, solder } of results.values()) {
        assert.ok(solder?.isMesh)
        assert.equal(solder.parent, null)
        assert.equal(root.getObjectById(solder.id), undefined)
        assert.ok(solder.material.metalness > 0.5)
        assert.ok(solder.geometry.index.count > 0)
    }
    assert.notEqual(top.solder.geometry, bottom.solder.geometry)
    assert.notEqual(top.solder.material, bottom.solder.material)
    const above = new THREE.Box3().setFromObject(top.solder)
    const below = new THREE.Box3().setFromObject(bottom.solder)
    assert.ok(above.min.z > 30 && above.min.x < 60 && above.max.x > 100)
    assert.ok(above.min.y > -50 && above.max.y < -30)
    assert.ok(below.max.z < -30 && below.min.y < 20 && below.max.y > 60)
    assert.ok(below.min.x > -90 && below.max.x < -70)
})

test('only the exposed, owned land under a seated foot receives solder', async () => {
    const scene = sample()
    scene.detail.pads[0].hasTopSolderMaskOpening = false
    const { solder } = (await load(scene)).get('A1')
    assert.ok(solder?.isMesh)
    const bounds = new THREE.Box3().setFromObject(solder)
    assert.ok(bounds.min.x > 89 && bounds.max.x < 111)
    assert.ok(bounds.min.x < 100 && bounds.max.x > 100)

    scene.detail.pads[1].componentIndex = 1
    assert.equal((await load(scene)).get('A1').solder, null)
    scene.detail.pads[1].componentIndex = 0
    scene.externalPlacements[0].positionMil.z += 20
    assert.equal((await load(scene)).get('A1').solder, null)
})

test('empty, covered, wrong-side or displaced lands never create free-standing joints', async () => {
    for (const change of [
        { hasTopSolderMaskOpening: false },
        { isSolderMaskOnly: true },
        { dnp: true },
        { layerId: 32, hasBottomSolderMaskOpening: true },
        { y: 400 }
    ]) {
        const scene = sample()
        for (const pad of scene.detail.pads) Object.assign(pad, change)
        assert.equal(
            (await load(scene)).get('A1').solder,
            null,
            JSON.stringify(change)
        )
    }
    const scene = sample()
    scene.detail.pads = []
    assert.equal((await load(scene)).get('A1').solder, null)
})

test('unpopulated, invisible and translucent placements return only their model', async () => {
    for (const [component, placement] of [
        [{ doNotPopulate: true }, {}],
        [{ populated: false }, {}],
        [{}, { dnp: true }],
        [{}, { bodyOpacity: 0 }],
        [{}, { bodyOpacity: 0.5 }]
    ]) {
        const scene = sample()
        Object.assign(scene.components[0], component)
        Object.assign(scene.externalPlacements[0], placement)
        const { root, solder } = (await load(scene)).get('A1')
        assert.ok(root.isGroup)
        assert.equal(solder, null)
    }
})

test('invisible model faces do not leave a joint beside a visible contact', async () => {
    const scene = sample()
    scene.externalPlacements[0].externalModel = {
        format: 'wrl',
        name: 'part.wrl',
        payloadText: '#VRML V2.0 utf8',
        preserveSourceOrigin: true
    }
    const group = new THREE.Group()
    for (const x of [-20, 20]) {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(10, 10, 12),
            new THREE.MeshPhongMaterial()
        )
        mesh.position.set(x, 0, 6)
        group.add(mesh)
    }
    const loader = { createVrmlLoader: () => ({ parse: () => group }) }
    group.children[0].material.visible = false
    const { solder } = (await load(scene, loader)).get('A1')
    assert.ok(solder?.isMesh)
    assert.ok(new THREE.Box3().setFromObject(solder).min.x > 89)
    group.children[1].visible = false
    assert.equal((await load(scene, loader)).get('A1').solder, null)
    group.children[1].visible = true
    group.visible = false
    assert.equal((await load(scene, loader)).get('A1').solder, null)
})

test('a temporary model toggle still prepares joints for when the model is shown', async () => {
    const models = new THREE.Group()
    models.visible = false
    const { solder } = (await load(sample(), undefined, models)).get('A1')
    assert.ok(solder?.isMesh)
    assert.equal(models.visible, false)
})

test('loading without a placement callback keeps the original model geometry alone', async () => {
    const externalModelsGroup = new THREE.Group()
    const diagnostics = await PcbScene3dExternalModels.loadIntoScene({
        three: THREE,
        sceneDescription: sample(),
        externalModelsGroup
    })
    assert.deepEqual(diagnostics, [])
    const meshes = []
    externalModelsGroup.traverse((node) => {
        if (node.isMesh) meshes.push(node)
    })
    assert.equal(meshes.length, 3)
    assert.ok(meshes.every((mesh) => mesh.material.color.getHex() === 0x28272a))
})
