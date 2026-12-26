import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dModelContacts } from '../src/PcbScene3dModelContacts.mjs'

const board = { centerX: 310, centerY: 210, thicknessMil: 60 }
const seat = 1.6
const height = 18

/**
 * Draw an edge contact with an open half hole and a closed via behind it.
 * @param {number} y Center along the module edge in mils.
 * @returns {THREE.Shape} Contact footprint.
 */
function terminal(y) {
    const shape = new THREE.Shape()
    shape.moveTo(0, y - 13)
    shape.lineTo(41, y - 13)
    shape.lineTo(41, y + 13)
    shape.lineTo(0, y + 13)
    shape.lineTo(0, y + 8)
    shape.absarc(0, y, 8, Math.PI / 2, -Math.PI / 2, true)
    shape.closePath()
    const via = new THREE.Path()
    via.absarc(21, y, 4, 0, Math.PI * 2, true)
    shape.holes.push(via)
    return shape
}

/**
 * Only the first contact has a matching land. The second shares its mesh
 * and material, while an additional unoccupied pad lies on the other side.
 * @param {'top'|'bottom'} mountSide Mounted face.
 * @param {object} [overrides] Properties of the matching pad.
 * @returns {{ solder: THREE.Mesh | null, frame: THREE.Matrix4 }} Board-space result and pad pose.
 */
function sample(mountSide, overrides = {}) {
    const top = mountSide === 'top'
    const sign = top ? 1 : -1
    const rotation = top ? 0 : 90
    const root = new THREE.Group()
    new THREE.Group().add(root)
    root.position.set(36, -22, (sign * board.thicknessMil) / 2)
    root.rotation.z = THREE.MathUtils.degToRad(rotation)
    root.scale.z = sign
    root.updateMatrix()

    const geometry = new THREE.ExtrudeGeometry([terminal(0), terminal(48)], {
        depth: height,
        bevelEnabled: false
    })
    geometry.translate(0, 0, seat)
    root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()))
    const body = new THREE.Mesh(
        new THREE.BoxGeometry(20, 74, 12),
        new THREE.MeshStandardMaterial()
    )
    body.position.set(45, 24, 10)
    root.add(body)

    const pads = [0, -48].map((y) => {
        const center = new THREE.Vector3(0, y, 0).applyMatrix4(root.matrix)
        return {
            x: board.centerX + center.x,
            y: board.centerY + center.y,
            rotation,
            sizeMidX: 60,
            sizeMidY: 30,
            shapeMid: 2,
            componentIndex: 1,
            hasTopSolderMaskOpening: top,
            hasBottomSolderMaskOpening: !top
        }
    })
    Object.assign(pads[0], overrides)
    const contacts = new PcbScene3dModelContacts(THREE, {
        board,
        detail: { pads }
    })
    const solder = contacts.apply({ componentIndex: 1, mountSide }, root, true)
    return { solder, frame: root.matrix }
}

/**
 * Probe the front-facing solder surface from outside the board.
 * @param {THREE.Mesh} mesh Generated joints.
 * @param {THREE.Matrix4} frame Local pad axes with Z pointing out of the board.
 * @param {number} x Distance inward from the module edge.
 * @param {number} y Distance along the module edge.
 * @returns {number | null} Rise over the substrate, or null over empty space.
 */
function rise(mesh, frame, x, y) {
    const origin = new THREE.Vector3(x, y, 40).applyMatrix4(frame)
    const direction = new THREE.Vector3(0, 0, -1).transformDirection(frame)
    const hit = new THREE.Raycaster(origin, direction).intersectObject(mesh)[0]
    return hit ? 40 - hit.distance : null
}

for (const side of ['top', 'bottom']) {
    test(`solder climbs into the open edge recess on the ${side} face and leaves the closed via clear`, () => {
        const { solder, frame } = sample(side)
        assert.ok(solder?.isMesh)
        const toe = rise(solder, frame, -18, 0.5)
        const recess = rise(solder, frame, 5, 0.5)
        assert.ok(toe > 0 && recess > toe, 'solder rises toward the recess')
        assert.equal(rise(solder, frame, 5, 10), null, 'solid shoulder')
        assert.equal(rise(solder, frame, 21, 0), null, 'closed via')
        assert.equal(rise(solder, frame, -18, -48), null, 'unoccupied land')

        const inverse = frame.clone().invert()
        const position = solder.geometry.attributes.position
        for (let i = 0; i < position.count; i++) {
            const point = new THREE.Vector3()
                .fromBufferAttribute(position, i)
                .applyMatrix4(inverse)
            assert.ok(Math.abs(point.x) <= 30 && Math.abs(point.y) <= 15)
            assert.ok(point.z > 0 && point.z < seat + height)
        }
    })
}

test('a castellated contact cannot wet a masked or unrelated pad', () => {
    assert.equal(sample('top', { hasTopSolderMaskOpening: false }).solder, null)
    assert.equal(sample('bottom', { componentIndex: 2 }).solder, null)
})
