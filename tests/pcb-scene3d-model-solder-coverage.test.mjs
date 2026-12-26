import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dModelContacts } from '../src/PcbScene3dModelContacts.mjs'
import { PcbScene3dPadFactory } from '../src/PcbScene3dPadFactory.mjs'

const board = { thicknessMil: 60, centerX: 410, centerY: 165 }
const origin = { x: 65, y: -37 }
const copper = PcbScene3dPadFactory.surfaceZ(board, 0)

/** Make an opaque model solid whose underside sits on the substrate. */
function solid(width, depth, height) {
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(width, depth, height),
        new THREE.MeshStandardMaterial({ color: 0x242728 })
    )
    mesh.position.z = height / 2
    return mesh
}

/** Seat a simplified package with known pad ownership on a mirrored board. */
function sample({ side = 'top', width = 84, rows = [0] } = {}) {
    const sign = side === 'top' ? 1 : -1
    const face = side === 'top' ? 'Top' : 'Bottom'
    const owner = {
        componentKey: 'fixture-a',
        componentIndex: 7,
        mountSide: side
    }
    const placement = { componentKey: owner.componentKey, mountSide: side }
    const pads = []
    for (const x of [-48, 48]) {
        for (const y of rows) {
            pads.push({
                name: String(pads.length + 1),
                componentIndex: owner.componentIndex,
                x: board.centerX + origin.x + x,
                y: board.centerY + origin.y + sign * y,
                [`size${face}X`]: 28,
                [`size${face}Y`]: 24,
                [`shape${face}`]: 2,
                [`has${face}SolderMaskOpening`]: true,
                [`has${face}PasteMaskOpening`]: true
            })
        }
    }

    const scene = {
        board,
        components: [owner],
        externalPlacements: [placement],
        detail: { pads }
    }
    const parent = new THREE.Group()
    parent.scale.x = -1
    const root = new THREE.Group()
    parent.add(root)
    root.position.set(origin.x, origin.y, (sign * board.thicknessMil) / 2)
    if (sign < 0) root.rotation.x = Math.PI
    const body = solid(width, rows.length > 1 ? 70 : 42, 24)
    root.add(body)
    return { scene, owner, placement, pads, root, body, sign }
}

/** Measure model contacts and build the actual placement solder mesh. */
function render({ scene, root, placement }) {
    return new PcbScene3dModelContacts(THREE, scene).apply(
        placement,
        root,
        true
    )
}

/** Count front-facing solder surfaces at a point away from mesh seams. */
function surfaces(mesh, x, y = 0, sign = 1) {
    const ray = new THREE.Raycaster(
        new THREE.Vector3(
            origin.x + x + 0.37,
            origin.y + sign * (y + 0.81),
            sign * 100
        ),
        new THREE.Vector3(0, 0, -sign),
        0,
        100
    )
    return ray
        .intersectObject(mesh)
        .filter((hit) => sign * hit.point.z > copper).length
}

/** Add a real, individually switchable lead to the left land. */
function lead(root) {
    const foot = solid(12, 14, 8)
    foot.position.x = -48
    const group = new THREE.Group().add(foot)
    root.add(group)
    return foot
}

test('a broad case solders only its own exposed terminals and keeps the supplied case color', () => {
    const fixture = sample({ rows: [-22, 22] })
    const { pads, body } = fixture
    pads[1].componentIndex = 8
    pads[2].hasTopSolderMaskOpening = false
    const mesh = render(fixture)
    assert.ok(mesh?.isMesh)
    assert.equal(surfaces(mesh, -54, -22), 1)
    assert.equal(surfaces(mesh, -54, 22), 0)
    assert.equal(surfaces(mesh, 54, -22), 0)
    assert.equal(surfaces(mesh, 54, 22), 1)
    assert.equal(body.material.metalness, 0)
    assert.equal(body.material.color.getHex(), 0x242728)
})

test('a centered package between detached rows gets separate deposits on its mounted side', () => {
    for (const side of ['top', 'bottom']) {
        const fixture = sample({ side, width: 30, rows: [-22, 22] })
        const mesh = render(fixture)
        assert.ok(mesh?.isMesh)
        for (const x of [-48, 48]) {
            for (const y of [-22, 22]) {
                assert.equal(surfaces(mesh, x, y, fixture.sign), 1)
                assert.equal(surfaces(mesh, x, y, -fixture.sign), 0)
                assert.equal(surfaces(mesh, x / 2, y, fixture.sign), 0)
            }
        }
        const { position } = mesh.geometry.attributes
        for (let i = 0; i < position.count; i++) {
            const x = Math.abs(position.getX(i) - origin.x)
            const y = Math.abs(position.getY(i) - origin.y)
            assert.ok(Math.abs(x - 48) < 14 && Math.abs(y - 22) < 12)
        }
    }
})

test('a measured foot retains its open center while the missing terminal receives one deposit', () => {
    const fixture = sample()
    const foot = lead(fixture.root)
    const mesh = render(fixture)
    assert.ok(mesh?.isMesh)
    assert.ok(foot.material.metalness > 0.5)
    assert.equal(surfaces(mesh, -48), 0)
    assert.equal(surfaces(mesh, -58), 1)
    assert.equal(surfaces(mesh, 48), 1)
    assert.equal(surfaces(mesh, 58), 1)
})

test('a hidden or translucent contact stays bare beside a visible case and terminal', () => {
    for (const hide of [
        (foot) => (foot.parent.visible = false),
        (foot) => (foot.material.visible = false),
        (foot) => (foot.material.transparent = true),
        (foot) => (foot.material.opacity = 0.4),
        (foot) => {
            foot.material = new THREE.MeshPhysicalMaterial({
                transmission: 0.6
            })
        }
    ]) {
        const fixture = sample({ width: 30 })
        hide(lead(fixture.root))
        const mesh = render(fixture)
        assert.ok(mesh?.isMesh)
        assert.equal(surfaces(mesh, -48), 0)
        assert.equal(surfaces(mesh, -58), 0)
        assert.equal(surfaces(mesh, 48), 1)
    }
})

test('ambiguous ownership, unpopulated parts and displaced or invisible models do not infer joints', () => {
    for (const change of [
        ({ owner }) => (owner.dnp = true),
        ({ placement }) => (placement.populated = false),
        ({ pads }) => pads.forEach((pad) => (pad.doNotPopulate = true)),
        ({ placement }) => (placement.componentIndex = 99),
        ({ owner }) => (owner.mountSide = 'bottom'),
        ({ scene, owner }) => scene.components.push({ ...owner }),
        ({ scene, placement }) =>
            scene.externalPlacements.push({ ...placement }),
        ({ root }) => (root.position.y += 120),
        ({ root }) => (root.position.z += 15),
        ({ body }) => (body.visible = false),
        ({ body }) => (body.material.opacity = 0.4),
        ({ placement }) => (placement.bodyOpacity = 0.4)
    ]) {
        const fixture = sample()
        change(fixture)
        assert.equal(render(fixture), null, String(change))
    }
})

test('independent model roots for one placement retain only their measured contacts', () => {
    const fixture = sample()
    fixture.scene.externalPlacements.push({ ...fixture.placement })
    lead(fixture.root)
    const mesh = render(fixture)
    assert.ok(mesh?.isMesh)
    assert.equal(surfaces(mesh, -58), 1)
    assert.equal(surfaces(mesh, 48), 0)
})

test('a translucent cover spanning the package does not hide measured or inferred contacts', () => {
    const fixture = sample()
    fixture.body.material.transparent = true
    fixture.body.material.opacity = 0.4
    fixture.root.add(solid(30, 20, 6))
    lead(fixture.root)
    const mesh = render(fixture)
    assert.ok(mesh?.isMesh)
    assert.equal(surfaces(mesh, -48), 0)
    assert.equal(surfaces(mesh, -58), 1)
    assert.equal(surfaces(mesh, 48), 1)
})

test('hidden feet in one material group still suppress each of their separate deposits', () => {
    const fixture = sample({ rows: [-22, 22] })
    const coordinates = []
    for (const y of [-22, 22]) {
        const geometry = new THREE.BoxGeometry(12, 14, 8)
            .translate(-48, y, 4)
            .toNonIndexed()
        coordinates.push(...geometry.attributes.position.array)
    }
    const group = new THREE.BufferGeometry()
    group.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(coordinates, 3)
    )
    const row = new THREE.Mesh(group, new THREE.MeshStandardMaterial())
    row.visible = false
    fixture.root.add(row)
    const mesh = render(fixture)
    assert.ok(mesh?.isMesh)
    for (const y of [-22, 22]) {
        assert.equal(surfaces(mesh, -48, y), 0)
        assert.equal(surfaces(mesh, 48, y), 1)
    }
})
