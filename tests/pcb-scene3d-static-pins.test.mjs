import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dContactPads } from '../src/PcbScene3dContactPads.mjs'
import { PcbScene3dSolderJoints } from '../src/PcbScene3dSolderJoints.mjs'
import { PcbScene3dSolderLayer } from '../src/PcbScene3dSolderLayer.mjs'
import { PcbScene3dStaticBodyFactory } from '../src/PcbScene3dStaticBodyFactory.mjs'
import { PcbScene3dStaticPins } from '../src/PcbScene3dStaticPins.mjs'

const board = { centerX: 310, centerY: 215, thicknessMil: 60 }

/** A fake board-mounted pin, with a shorter protrusion on its underside. */
function pin(x, radiusMil = 8, z = 11) {
    return {
        positionMil: { x, y: -13, z },
        bodyColor: { raw: 0x8795a1 },
        geometry: { kind: 'cylinder', radiusMil, heightMil: 90 }
    }
}

/** A matching annulus in uncentered board coordinates. */
function pad(x, options = {}) {
    return {
        x: x + board.centerX,
        y: -13 + board.centerY,
        componentIndex: 0,
        isPlated: true,
        holeDiameter: 24,
        sizeMidX: 56,
        sizeMidY: 56,
        shapeMid: 1,
        ...options
    }
}

/** Measure detached bodies in the same frame and surface stack as the renderer. */
function draw(placements, pads, configure) {
    const contacts = new PcbScene3dContactPads({ board, detail: { pads } })
    const lands = contacts.owned(0)
    const bodies = PcbScene3dStaticBodyFactory.buildMany(THREE, placements)
    const materials = bodies.map(
        (body) => body.adjustmentGroup.children[0].material
    )
    configure?.(materials)
    const joints = new PcbScene3dSolderJoints(0)
    PcbScene3dStaticPins.collect(THREE, bodies, lands, joints)
    return { mesh: joints.build(THREE), materials }
}

/** Sample the outward-facing rendered joint on one face only. */
function probe(mesh, x, dy, sign) {
    const ray = new THREE.Raycaster(
        new THREE.Vector3(x, dy - 13, sign * 100),
        new THREE.Vector3(0, 0, -sign),
        0,
        100
    )
    const hit = ray.intersectObject(mesh)[0]
    return hit ? sign * hit.point.z : null
}

test('round pins in a multipart model retain their diameters, protrusions and colors', () => {
    const { mesh, materials } = draw(
        [pin(-40), pin(40, 14), pin(0, 97, 76)],
        [pad(-40), pad(40)]
    )
    assert.ok(mesh?.isMesh)
    for (const sign of [-1, 1]) {
        assert.equal(probe(mesh, -40, 0, sign), null)
        assert.ok(probe(mesh, -40, 10, sign) > 30)
        // The modeled shank can be slightly wider than the nominal drill.
        assert.equal(probe(mesh, 40, 10, sign), null)
        assert.ok(probe(mesh, 40, 16, sign) > 30)
        assert.equal(probe(mesh, 0, 0, sign), null)
    }
    const box = new THREE.Box3().setFromObject(mesh)
    assert.ok(box.min.z > -34 && box.max.z > 34 && box.max.z < 56)
    for (const material of materials.slice(0, 2)) {
        assert.equal(material.color.getHex(), 0x8795a1)
        assert.ok(material.metalness > 0.5)
    }
    assert.equal(materials[2].metalness, 0)
})

test('a rotated off-center flat pin follows the mount reflection and only protrudes through one land', () => {
    for (const mountSide of ['top', 'bottom']) {
        const sign = mountSide === 'top' ? 1 : -1
        const x = 70 - sign * 10
        const placement = {
            mountSide,
            rotationDeg: 90,
            positionMil: { x: 70, y: -13, z: sign * 23 },
            geometry: {
                kind: 'extruded-polygon',
                heightMil: 88,
                verticesMil: [
                    { x: -10, y: 6 },
                    { x: 10, y: 6 },
                    { x: 10, y: 14 },
                    { x: -10, y: 14 }
                ]
            }
        }
        const { mesh } = draw([placement], [pad(x)])
        assert.ok(mesh?.isMesh)
        assert.equal(probe(mesh, x, 8, sign), null)
        assert.ok(probe(mesh, x + 8, 0, sign) > 30)
        assert.equal(probe(mesh, x + 8, 0, -sign), null)
    }
})

test('covered copper does not wet and an explicit finish on a confirmed contact survives', () => {
    const { mesh, materials } = draw(
        [pin(5)],
        [pad(5, { hasTopSolderMaskOpening: false })],
        ([material]) => {
            material.roughness = 0.29
        }
    )
    assert.equal(probe(mesh, 5, 15, 1), null)
    assert.ok(probe(mesh, 5, 15, -1) > 30)
    assert.equal(materials[0].roughness, 0.29)
})

test('an oversized or displaced body, unplated drill or missing pin has no measured joint', () => {
    for (const [body, land] of [
        [pin(0, 19), pad(0)],
        [pin(0, 14), pad(0, { sizeMidX: 26 })],
        [pin(18), pad(0)],
        [pin(0), pad(0, { isPlated: false })],
        [pin(0, 8, 80), pad(0)]
    ]) {
        const { mesh, materials } = draw([body], [land])
        assert.equal(mesh, null)
        assert.equal(materials[0].metalness, 0)
    }
})

test('a multipart placement solders only the two occupied holes in its row', () => {
    const owner = { componentKey: 'fixture', componentIndex: 0 }
    const scene = {
        board,
        components: [owner],
        detail: { pads: [pad(-40), pad(40), pad(120)] }
    }
    const placements = [pin(0, 90, 76), pin(40), pin(-40)].map((part) => ({
        ...part,
        ...owner
    }))
    const bodies = PcbScene3dStaticBodyFactory.buildMany(THREE, placements)
    const copper = new THREE.Group()
    const models = new THREE.Group()
    const layer = new PcbScene3dSolderLayer(copper)
    layer.registerStatic(THREE, scene, bodies)
    for (const body of bodies) models.add(body.rootGroup)
    layer.prepare()
    assert.equal(copper.children.length, 1)
    const [mesh] = copper.children
    assert.ok(mesh.visible)
    for (const sign of [-1, 1]) {
        assert.equal(probe(mesh, 120, 0, sign), null)
        assert.equal(probe(mesh, 120, 13, sign), null)
        for (const x of [-40, 40]) {
            assert.equal(probe(mesh, x, 0, sign), null)
            assert.ok(probe(mesh, x, 13, sign) > 30)
        }
    }
    bodies[2].adjustmentGroup.position.x = 2
    layer.invalidate()
    layer.prepare()
    assert.equal(mesh.visible, false)
})

test('a short static pin wets just the face that it enters', () => {
    for (const sign of [-1, 1]) {
        const { mesh } = draw([pin(0, 8, sign * 52)], [pad(0)])
        assert.ok(mesh?.isMesh)
        assert.ok(probe(mesh, 12, 0, sign) > 30)
        const box = new THREE.Box3().setFromObject(mesh)
        assert.ok(sign * box.min.z > 30 && sign * box.max.z > 30)
    }
})
