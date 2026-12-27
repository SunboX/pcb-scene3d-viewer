import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dModelContacts } from '../src/PcbScene3dModelContacts.mjs'

const center = { x: 37, y: -16 }
const board = { centerX: 500, centerY: 300, thicknessMil: 60 }
const landRadius = 25
const tip = 55

/**
 * Seat one real lead in a board with a nonzero origin and a mirrored view.
 * The model has no vertices near either board face.
 * @param {THREE.BufferGeometry | null} geometry Lead in its own coordinates.
 * @param {object} [options] Optional pad properties and lead pose, in mils and radians.
 * @returns {THREE.Mesh | null} Generated solder in centered board coordinates.
 */
function joint(
    geometry,
    { pad = {}, angle = 0, offset = 0, mountSide = 'top' } = {}
) {
    const scene = {
        board,
        detail: {
            pads: [
                {
                    x: board.centerX + center.x,
                    y: board.centerY + center.y,
                    sizeMidX: 2 * landRadius,
                    sizeMidY: 2 * landRadius,
                    shapeMid: 1,
                    holeDiameter: 24,
                    isPlated: true,
                    ...pad
                }
            ]
        }
    }
    const parent = new THREE.Group()
    parent.scale.set(-1, 1, 1)
    const root = new THREE.Group()
    parent.add(root)
    root.position.set(center.x + offset, center.y, 0)
    root.rotation.z = angle
    if (geometry)
        root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()))
    return new PcbScene3dModelContacts(THREE, scene).apply(
        { mountSide },
        root,
        true
    )
}

/** A straight round wire along the board normal, spanning both faces. */
function wire() {
    return new THREE.CylinderGeometry(8, 8, 2 * tip, 32).rotateX(Math.PI / 2)
}

/**
 * Probe the actual rendered surface from the chosen side, avoiding assumptions
 * about vertex ordering or how many samples the fillet uses.
 * @param {THREE.Mesh} mesh Generated mesh.
 * @param {number} dx Offset from the hole along X.
 * @param {number} dy Offset from the hole along Y.
 * @param {number} [sign] Positive for the top, negative for the bottom.
 * @returns {number | null} Height above the substrate, or null over bare space.
 */
function rise(mesh, dx, dy, sign = 1) {
    const ray = new THREE.Raycaster(
        new THREE.Vector3(center.x + dx, center.y + dy, sign * (tip + 1)),
        new THREE.Vector3(0, 0, -sign)
    )
    const hit = ray.intersectObject(mesh)[0]
    if (!hit) return null
    assert.ok(sign * hit.point.z > 0, 'the probe sees the near face')
    assert.ok(
        sign * hit.face.normal.z > 0,
        'the winding faces away from the board'
    )
    return sign * hit.point.z - board.thicknessMil / 2
}

test('round wire has matching concave solder surfaces on both sides within the land and below the tip', () => {
    const mesh = joint(wire())
    assert.ok(mesh?.isMesh)
    assert.ok(mesh.material.isMeshStandardMaterial)
    assert.ok(mesh.material.metalness > 0.5)
    const { position, normal } = mesh.geometry.attributes
    for (let i = 0; i < position.count; i++) {
        const p = new THREE.Vector3().fromBufferAttribute(position, i)
        const n = new THREE.Vector3().fromBufferAttribute(normal, i)
        assert.ok(Math.abs(n.length() - 1) < 1e-5)
        assert.ok(Math.abs(p.z) > board.thicknessMil / 2)
        assert.ok(Math.abs(p.z) < tip)
        assert.ok(Math.hypot(p.x - center.x, p.y - center.y) <= landRadius)
    }
    const radii = [10, 16, 22]
    const profile = radii.map((r) => rise(mesh, r, 0))
    const [neck, middle, toe] = profile
    assert.ok(neck > middle && middle > toe && toe > 0)
    assert.ok(
        neck - middle > middle - toe,
        'solder climbs more steeply near the wire'
    )
    for (const [i, radius] of radii.entries()) {
        assert.ok(Math.abs(rise(mesh, radius, 0, -1) - profile[i]) < 1e-4)
    }
    assert.equal(rise(mesh, 0, 0), null)
})

test('the inner edge follows the long and short sides of a stamped lead in a slot', () => {
    const mesh = joint(new THREE.BoxGeometry(22, 6, 2 * tip).toNonIndexed(), {
        pad: {
            holeShape: 2,
            holeDiameter: 12,
            holeSlotLength: 30,
            sizeMidX: 58,
            sizeMidY: 32,
            shapeMid: 2
        }
    })
    assert.ok(mesh?.isMesh)
    for (const sign of [1, -1]) {
        assert.equal(rise(mesh, 8, 0, sign), null)
        assert.ok(rise(mesh, 0, 8, sign) > 0)
        assert.ok(rise(mesh, 18, 0, sign) > 0)
        assert.equal(rise(mesh, 0, 18, sign), null)
    }
})

test('a square pin turned on its corner keeps that orientation in a round hole', () => {
    const mesh = joint(new THREE.BoxGeometry(14, 14, 2 * tip), {
        angle: Math.PI / 4,
        mountSide: 'bottom'
    })
    assert.ok(mesh?.isMesh)
    // The probe lies between the inscribed and circumscribed circles.
    const radius = 8.5
    const diagonal = radius / Math.SQRT2
    for (const sign of [1, -1]) {
        assert.equal(rise(mesh, radius, 0, sign), null)
        assert.ok(rise(mesh, diagonal, diagonal, sign) > 0)
    }
})

test('a covered annulus stays clear while the opposite face can be soldered', () => {
    for (const sign of [1, -1]) {
        const mesh = joint(wire(), {
            pad: {
                hasTopSolderMaskOpening: sign > 0,
                hasBottomSolderMaskOpening: sign < 0
            }
        })
        assert.ok(mesh?.isMesh)
        assert.ok(rise(mesh, 15, 0, sign) > 0)
        const box = new THREE.Box3().setFromObject(mesh)
        assert.ok(sign > 0 ? box.min.z > 0 : box.max.z < 0)
    }
})

test('non-plated holes, holes without copper, and empty holes have no fillet', () => {
    assert.equal(joint(wire(), { pad: { isPlated: false } }), null)
    assert.equal(joint(wire(), { pad: { sizeMidX: 24, sizeMidY: 24 } }), null)
    assert.equal(joint(null), null)
    // A pin intersecting the pad's bounds beside the bore is not in the hole.
    assert.equal(joint(wire(), { offset: 21 }), null)
})

for (const mountSide of ['top', 'bottom']) {
    test(`a ${mountSide} pin ending inside the board wets only the opposite exposed face`, () => {
        const sign = mountSide === 'top' ? -1 : 1
        // The modeled shank spans the center of the barrel but stops
        // inside it on the mounting side, before the housing starts.
        const shank = new THREE.CylinderGeometry(8, 8, tip + 10, 32)
            .rotateX(Math.PI / 2)
            .translate(0, 0, (sign * (tip - 10)) / 2)
        const mesh = joint(shank, { mountSide })
        assert.ok(mesh?.isMesh)
        assert.ok(rise(mesh, 10, 0, sign) > rise(mesh, 19, 0, sign))
        assert.ok(rise(mesh, 19, 0, sign) > 0)
        assert.equal(rise(mesh, 0, 0, sign), null)
        const bounds = new THREE.Box3().setFromObject(mesh)
        assert.ok(sign * bounds.min.z > board.thicknessMil / 2)
        assert.ok(sign * bounds.max.z > board.thicknessMil / 2)
        const opening =
            sign > 0 ? 'hasTopSolderMaskOpening' : 'hasBottomSolderMaskOpening'
        assert.equal(
            joint(shank, { mountSide, pad: { [opening]: false } }),
            null
        )
    })
}

test('recessed shanks need both a section inside the barrel and an exposed tip', () => {
    const buried = new THREE.BoxGeometry(10, 10, 36).translate(0, 0, -8)
    const outside = new THREE.BoxGeometry(10, 10, 18).translate(0, 0, -44)
    assert.equal(joint(buried), null)
    assert.equal(joint(outside), null)
})

test('a short tab in a slot keeps its own section beside a separate projection', () => {
    const scene = {
        board,
        detail: {
            pads: [
                {
                    x: board.centerX + center.x,
                    y: board.centerY + center.y,
                    holeShape: 2,
                    holeDiameter: 18,
                    holeSlotLength: 28,
                    isPlated: true,
                    sizeMidX: 48,
                    sizeMidY: 42,
                    shapeMid: 2
                }
            ]
        }
    }
    const root = new THREE.Group()
    new THREE.Group().add(root)
    root.position.set(center.x, center.y, 0)
    // Two solids intersect the land's bounding box. Only the stamped tab
    // sits in the slot. Neither solid reaches the bottom of the board.
    for (const [x, y, width] of [
        [17, 15, 6],
        [0, 0, 18]
    ]) {
        const part = new THREE.Mesh(
            new THREE.BoxGeometry(width, 6, 48),
            new THREE.MeshStandardMaterial()
        )
        part.position.set(x, y, 31)
        root.add(part)
    }
    const contacts = new PcbScene3dModelContacts(THREE, scene)
    const solder = contacts.apply({ mountSide: 'top' }, root, true)
    assert.ok(solder?.isMesh)
    assert.ok(rise(solder, 0, 10) > 0)
    assert.equal(rise(solder, 0, 0), null)
    assert.ok(new THREE.Box3().setFromObject(solder).min.z > 30)
    root.children[1].visible = false
    assert.equal(contacts.apply({ mountSide: 'top' }, root, true), null)
})
