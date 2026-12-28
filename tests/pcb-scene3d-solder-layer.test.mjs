import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dComponentAdjustmentRegistry } from '../src/PcbScene3dComponentAdjustmentRegistry.mjs'
import { PcbScene3dGeometryTransfer } from '../src/PcbScene3dGeometryTransfer.mjs'
import { PcbScene3dSolderLayer } from '../src/PcbScene3dSolderLayer.mjs'

/** Builds a placement and a stand-in joint with independent board coordinates. */
function sample() {
    const board = new THREE.Group()
    const copper = new THREE.Group()
    const models = new THREE.Group()
    const root = new THREE.Group()
    const target = new THREE.Group()
    const joint = new THREE.Mesh(
        new THREE.BoxGeometry(),
        new THREE.MeshStandardMaterial()
    )
    board.add(copper, models)
    models.add(root)
    root.add(target)
    root.position.set(13, 9, -30)
    root.rotation.x = Math.PI
    joint.position.set(17, 7, -32)
    const layer = new PcbScene3dSolderLayer(copper)
    return { board, copper, models, root, target, joint, layer }
}

test('joints use board coordinates and stay out of pickable models', () => {
    const { board, copper, models, root, target, joint, layer } = sample()
    layer.register(root, [target], null)
    assert.equal(copper.children.length, 0)
    layer.register(root, [target], joint)
    layer.prepare()
    assert.equal(joint.parent, copper)
    assert.equal(models.getObjectById(joint.id), undefined)
    assert.equal(joint.receiveShadow, true)
    assert.equal(joint.castShadow, false)
    board.scale.set(-1, 1, 1)
    assert.deepEqual(
        joint.getWorldPosition(new THREE.Vector3()).toArray(),
        [-17, 7, -32]
    )
    copper.visible = false
    const drawn = []
    board.traverseVisible((node) => drawn.push(node))
    assert.ok(!drawn.includes(joint))
    let disposed = 0
    joint.geometry.addEventListener('dispose', () => disposed++)
    joint.material.addEventListener('dispose', () => disposed++)
    PcbScene3dGeometryTransfer.dispose(copper)
    assert.equal(disposed, 2)
})

test('late placements respect the model switch, individual visibility and removal', () => {
    const { models, root, target, joint, layer } = sample()
    models.visible = false
    layer.register(root, [target], joint)
    layer.prepare()
    assert.equal(joint.visible, false)
    models.visible = true
    layer.invalidate()
    layer.prepare()
    assert.equal(joint.visible, true)

    const second = sample()
    models.add(second.root)
    second.root.visible = false
    layer.register(second.root, [second.target], second.joint)
    layer.prepare()
    assert.equal(second.joint.visible, false)
    assert.equal(joint.visible, true)

    root.visible = false
    second.root.visible = true
    layer.invalidate()
    layer.prepare()
    assert.equal(joint.visible, false)
    assert.equal(second.joint.visible, true)
    models.remove(second.root)
    layer.invalidate()
    layer.prepare()
    assert.equal(second.joint.visible, false)
})

test('pending and live adjustments hide solder until the authored pose is restored', () => {
    const { root, target, joint, layer } = sample()
    const registry = new PcbScene3dComponentAdjustmentRegistry(() => THREE)
    const authored = {
        scale: { x: 2 },
        offsetMil: { z: 8 },
        rotationDeg: { y: 90 }
    }
    target.userData.scene3dAdjustmentBaseline = authored
    registry.set('A1', { ...authored, offsetMil: { z: 9 } })
    registry.register('A1', target)
    layer.register(root, [target], joint)
    layer.prepare()
    assert.equal(joint.visible, false)
    for (const change of [
        { scale: { x: 1.5 } },
        { rotationDeg: { y: 120 } },
        { offsetMil: { x: 1, z: 8 } }
    ]) {
        registry.set('A1', authored)
        layer.invalidate()
        layer.prepare()
        assert.equal(joint.visible, true)
        registry.set('A1', { ...authored, ...change })
        layer.invalidate()
        layer.prepare()
        assert.equal(joint.visible, false)
    }
})

test('the solder switch covers incoming joints and respects parts hidden while off', () => {
    const { root, target, joint, layer } = sample()
    layer.register(root, [target], joint)
    layer.prepare()
    assert.equal(joint.visible, true)
    layer.prepare(new Set(), true, false)
    assert.equal(joint.visible, false)
    const incoming = sample()
    layer.register(incoming.root, [incoming.target], incoming.joint)
    const fallback = sample()
    layer.register([], [fallback.target], fallback.joint, 'A1')
    layer.prepare(new Set(), true, false)
    assert.equal(incoming.joint.visible, false)
    assert.equal(fallback.joint.visible, false)
    root.parent.visible = false
    layer.prepare(new Set(['A1']), true, true)
    assert.equal(joint.visible, false)
    assert.equal(incoming.joint.visible, true)
    assert.equal(fallback.joint.visible, false)
    assert.equal(joint.material.visible, true)
})
