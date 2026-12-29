import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dMaterialFinish } from '../src/PcbScene3dMaterialFinish.mjs'
import { PcbScene3dModelContacts } from '../src/PcbScene3dModelContacts.mjs'

const SILVER = 0xd2d1c7
const PALE_GOLD = 0xdbbc7e

/** Match the display channels used to infer the finish of a model color. */
function display(color) {
    return new THREE.Color(color).convertLinearToSRGB().toArray()
}

/** A folded cover with mounting tabs, a dark insert and two separate pins. */
function connector() {
    const geometry = new THREE.BufferGeometry()
    const positions = []
    const materials = []

    /** Collect the boxes of a single draw group, in mils. */
    function group(color, boxes) {
        const start = positions.length / 3
        for (const [x, y, z, width, depth, height] of boxes) {
            const box = new THREE.BoxGeometry(width, depth, height)
            box.translate(x, y, z)
            positions.push(...box.toNonIndexed().attributes.position.array)
        }
        geometry.addGroup(start, positions.length / 3 - start, materials.length)
        materials.push(
            new THREE.MeshStandardMaterial({
                color,
                ...PcbScene3dMaterialFinish.modelProperties(display(color))
            })
        )
    }

    // The left wall and its tab share a draw group with one isolated pin.
    group(SILVER, [
        [-115, 70, 90.5, 10, 160, 59],
        [-115, 0, 46, 10, 20, 30],
        [-35, 0, 46, 10, 10, 30]
    ])
    group(SILVER, [
        [0, 70, 125, 240, 160, 10],
        [115, 70, 90.5, 10, 160, 59],
        [115, 0, 46, 10, 20, 30]
    ])
    group(0x262525, [[0, 70, 90, 200, 144, 58]])
    group(PALE_GOLD, [[35, 0, 46, 10, 10, 30]])
    geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(positions, 3)
    )
    return new THREE.Mesh(geometry, materials)
}

/** Probe an actual face without assuming how the draw groups were split. */
function surface(mesh, x, y, fromAbove = false) {
    const origin = new THREE.Vector3(x, y, fromAbove ? 200 : 0)
    const direction = new THREE.Vector3(0, 0, fromAbove ? -1 : 1)
    const ray = new THREE.Raycaster(mesh.localToWorld(origin), direction)
    const [hit] = ray.intersectObject(mesh)
    return mesh.material[hit.face.materialIndex]
}

test('A silver shell keeps its satin finish across groups while the separate pins receive contact finishes', () => {
    const angle = Math.PI / 6
    const pads = [-115, -35, 35, 115].map((x) => ({
        x: x * Math.cos(angle),
        y: x * Math.sin(angle),
        sizeTopX: 40,
        sizeTopY: 40,
        shapeTop: 1
    }))
    const contacts = new PcbScene3dModelContacts(THREE, {
        board: { thicknessMil: 60 },
        detail: { pads }
    })
    const mesh = connector()
    const original = mesh.geometry
    const groups = structuredClone(original.groups)
    const positions = original.attributes.position.array.slice()
    const root = new THREE.Group().add(mesh)
    root.rotation.z = angle
    new THREE.Group().add(root)
    contacts.apply({ mountSide: 'top' }, root, true)

    assert.deepEqual(original.groups, groups)
    assert.deepEqual(original.attributes.position.array, positions)
    assert.equal(surface(mesh, 0, 70).metalness, 0)
    assert.ok(PcbScene3dMaterialFinish.isTinned(surface(mesh, -35, 0)))
    assert.ok(PcbScene3dMaterialFinish.isGilded(surface(mesh, 35, 0)))
    for (const face of [
        surface(mesh, -115, 0),
        surface(mesh, 115, 0),
        surface(mesh, 0, 70, true)
    ]) {
        assert.equal(face.color.getHex(), SILVER)
        assert.ok(PcbScene3dMaterialFinish.isInferred(face, display(SILVER)))
    }
})
