import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dModelContacts } from '../src/PcbScene3dModelContacts.mjs'

const board = { centerX: 350, centerY: 215, thicknessMil: 60 }

/**
 * Draw two equal terminals on distinct lands with the same mounting height.
 * @param {boolean} drilled Whether the terminals cross the board.
 * @param {boolean} [reverse] Whether to read the lands in the opposite order.
 * @returns {THREE.Mesh} Solder in centered board coordinates.
 */
function pair(drilled, reverse = false) {
    const root = new THREE.Group()
    new THREE.Group().add(root)
    const geometry = drilled
        ? new THREE.CylinderGeometry(7, 7, 120, 24).rotateX(Math.PI / 2)
        : new THREE.BoxGeometry(20, 12, 16)
    const pads = []
    for (const x of [-60, 60]) {
        const material = new THREE.MeshStandardMaterial({
            color: drilled ? 0xffc124 : 0x9ca6b7
        })
        const terminal = new THREE.Mesh(geometry, material)
        terminal.position.set(x, 0, drilled ? 0 : board.thicknessMil / 2 + 9.5)
        root.add(terminal)
        pads.push({
            x: board.centerX + x,
            y: board.centerY,
            ...(drilled
                ? {
                      shapeMid: 1,
                      sizeMidX: 44,
                      sizeMidY: 44,
                      isPlated: true,
                      holeDiameter: 20
                  }
                : { shapeTop: 2, sizeTopX: 40, sizeTopY: 30 })
        })
    }
    if (reverse) pads.reverse()
    const contacts = new PcbScene3dModelContacts(THREE, {
        board,
        detail: { pads }
    })
    const solder = contacts.apply({ mountSide: 'top' }, root, true)
    assert.ok(solder?.isMesh)
    return solder
}

/**
 * Compare the two upper surfaces by height so translated XY positions
 * cannot be mistaken for a difference in the amount of solder.
 * @param {THREE.Mesh} solder Two matching joints.
 */
function checkVariation(solder) {
    const left = []
    const right = []
    const position = solder.geometry.attributes.position
    for (let i = 0; i < position.count; i++) {
        const height = position.getZ(i) - board.thicknessMil / 2
        if (height <= 0) continue
        const profile = position.getX(i) < 0 ? left : right
        profile.push(height)
    }
    assert.ok(left.length > 0)
    assert.equal(left.length, right.length)
    const difference = Math.max(...left.map((z, i) => Math.abs(z - right[i])))
    assert.ok(
        difference > 0.01,
        'distinct lands have distinct wetting profiles'
    )
    assert.ok(
        difference < Math.max(...left, ...right) / 4,
        'variation stays subtle'
    )
}

for (const drilled of [false, true]) {
    const type = drilled ? 'through-hole' : 'surface-mount'
    test(`${type} solder varies between pads but is stable across reloads and pad order`, () => {
        const first = pair(drilled)
        checkVariation(first)
        for (const repeat of [pair(drilled), pair(drilled, true)]) {
            assert.deepEqual(
                repeat.geometry.index.array,
                first.geometry.index.array
            )
            for (const key of ['position', 'normal']) {
                assert.deepEqual(
                    repeat.geometry.attributes[key].array,
                    first.geometry.attributes[key].array
                )
            }
            assert.ok(repeat.material.color.equals(first.material.color))
        }
    })
}

test('surface-mount and through-hole joints share a neutral alloy regardless of terminal color', () => {
    const surface = pair(false)
    const through = pair(true)
    const { color } = surface.material
    assert.ok(color.equals(through.material.color))
    assert.ok(color.r > 0 && color.r < 1)
    assert.equal(color.r, color.g)
    assert.equal(color.g, color.b)
    for (const mesh of [surface, through]) {
        assert.equal(mesh.material.vertexColors, false)
        assert.ok(mesh.material.metalness > 0.5)
        assert.equal(mesh.material.polygonOffsetFactor, 0)
    }
})

/**
 * Extrude a single L-shaped conductor across its width. Its thin horizontal
 * toe and high vertical heel belong to the same mesh and material.
 * @param {number} thickness Thickness of the flat toe in mils.
 * @returns {THREE.BufferGeometry} Conductor in local coordinates.
 */
function bentLead(thickness) {
    const shape = new THREE.Shape()
    shape.moveTo(-12, 0)
    shape.lineTo(12, 0)
    shape.lineTo(12, 23)
    shape.lineTo(7, 23)
    shape.lineTo(7, thickness)
    shape.lineTo(-12, thickness)
    shape.closePath()
    return new THREE.ExtrudeGeometry(shape, { depth: 12, bevelEnabled: false })
        .rotateX(Math.PI / 2)
        .translate(0, 6, 0)
}

for (const mountSide of ['top', 'bottom']) {
    test(`solder on the ${mountSide} face remains below the flat toe of a bent lead`, () => {
        const thickness = 1.8
        const clearance = 1.5
        const sign = mountSide === 'top' ? 1 : -1
        const root = new THREE.Group()
        new THREE.Group().add(root)
        root.position.set(45, -35, (sign * board.thicknessMil) / 2)
        root.rotation.z = Math.PI / 2
        root.scale.z = sign
        const terminal = new THREE.Mesh(
            bentLead(thickness),
            new THREE.MeshStandardMaterial()
        )
        terminal.position.z = clearance
        root.add(terminal)
        const pad = {
            x: board.centerX + root.position.x,
            y: board.centerY + root.position.y,
            sizeMidX: 46,
            sizeMidY: 30,
            shapeMid: 2,
            rotation: 90
        }
        const contacts = new PcbScene3dModelContacts(THREE, {
            board,
            detail: { pads: [pad] }
        })
        const solder = contacts.apply({ mountSide }, root, true)
        assert.ok(solder?.isMesh)
        const inverse = root.matrix.clone().invert()
        const position = solder.geometry.attributes.position
        let toe = -Infinity
        let heel = -Infinity
        for (let i = 0; i < position.count; i++) {
            const point = new THREE.Vector3()
                .fromBufferAttribute(position, i)
                .applyMatrix4(inverse)
            if (point.x < 0) toe = Math.max(toe, point.z)
            if (point.x > 7) heel = Math.max(heel, point.z)
        }
        const roof = clearance + thickness
        assert.ok(toe > clearance, 'solder wets the thin end')
        assert.ok(
            toe < roof,
            'solder does not emerge through the horizontal metal'
        )
        assert.ok(
            heel > roof,
            'the adjoining upright section still supports a higher fillet'
        )
    })
}

/**
 * A common material covers two rows at different heights and a further
 * detached foot. Their seat is measured from the top of the copper.
 * @param {number} sign Orientation of the mounted face.
 * @returns {THREE.Mesh} Generated solder, in centered board coordinates.
 */
function staggered(sign) {
    const pads = []
    const vertices = []
    for (const [x, y, z] of [
        [-32, -18, 0.8],
        [-32, 18, 0.8],
        [32, -18, 3.7],
        [32, 18, 3.7],
        [0, 65, 9]
    ]) {
        const foot = new THREE.BoxGeometry(14, 12, 5)
            .toNonIndexed()
            .translate(x, y, z + 2.5)
        vertices.push(...foot.attributes.position.array)
        pads.push({
            x: board.centerX + x + Math.sign(x) * 9,
            y: board.centerY + y,
            sizeMidX: 42,
            sizeMidY: 18,
            shapeMid: 2
        })
    }
    const root = new THREE.Group()
    new THREE.Group().add(root)
    root.position.z = (sign * board.thicknessMil) / 2
    root.scale.z = sign
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(vertices, 3)
    )
    root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()))
    const body = new THREE.Mesh(
        new THREE.BoxGeometry(45, 50, 24),
        new THREE.MeshStandardMaterial()
    )
    body.position.z = 22
    root.add(body)
    return new PcbScene3dModelContacts(THREE, {
        board,
        detail: { pads }
    }).apply({ mountSide: sign > 0 ? 'top' : 'bottom' }, root, true)
}

test('the solder spans different clearances above the copper within one lead row', () => {
    for (const sign of [-1, 1]) {
        const solder = staggered(sign)
        assert.ok(solder?.isMesh)
        const position = solder.geometry.attributes.position
        const hits = new Set()
        for (let i = 0; i < position.count; i++) {
            const x = position.getX(i)
            const y = position.getY(i)
            const z = sign * position.getZ(i) - board.thicknessMil / 2
            assert.ok(y < 30, 'no solder below a suspended foot')
            const bottom = x > 0 ? 3.7 : 0.8
            assert.ok(z < bottom + 5, 'the solder stays below each metal roof')
            if (
                z > bottom &&
                Math.abs(Math.abs(x) - 32) < 7 &&
                Math.abs(Math.abs(y) - 18) < 6
            ) {
                hits.add([Math.sign(x), Math.sign(y)].join('/'))
            }
        }
        assert.equal(
            hits.size,
            4,
            'each of the four terminals touches the fillet'
        )
    }
})

test('a case grazing a land cannot absorb a separate terminal on that land', () => {
    const root = new THREE.Group()
    new THREE.Group().add(root)
    const terminal = new THREE.Mesh(
        new THREE.BoxGeometry(10, 18, 8),
        new THREE.MeshStandardMaterial()
    )
    const body = new THREE.Mesh(
        new THREE.BoxGeometry(54, 18, 18),
        new THREE.MeshStandardMaterial({ color: 0x151515 })
    )
    terminal.position.set(1, 0, board.thicknessMil / 2 + 4)
    body.position.set(34, 0, board.thicknessMil / 2 + 9)
    root.add(terminal, body)
    const pad = {
        x: board.centerX,
        y: board.centerY,
        sizeTopX: 40,
        sizeTopY: 40,
        shapeTop: 2
    }
    const contacts = new PcbScene3dModelContacts(THREE, {
        board,
        detail: { pads: [pad] }
    })
    const solder = contacts.apply({ mountSide: 'top' }, root, true)
    assert.ok(solder?.isMesh)
    assert.equal(body.material.metalness, 0)
    assert.ok(terminal.material.metalness > 0.5)
    assert.ok(
        new THREE.Box3().setFromObject(solder).max.z <
            board.thicknessMil / 2 + 8
    )
})
