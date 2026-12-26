import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dPadFactory } from '../src/PcbScene3dPadFactory.mjs'
import { PcbScene3dStaticBodyFactory } from '../src/PcbScene3dStaticBodyFactory.mjs'
import { PcbScene3dSolderLayer } from '../src/PcbScene3dSolderLayer.mjs'

/** Creates an off-center rectangular body with opposite pairs of SMD pads. */
function sample(side = 'top', rotation = 0, columns = [0]) {
    const board = { centerX: 305, centerY: 462, thicknessMil: 80 }
    const bottom = side === 'bottom'
    const face = bottom ? 'Bottom' : 'Top'
    const half = columns.length === 1 ? 19 : 48
    const placement = {
        designator: 'A1',
        selectionKey: 'solid-1',
        mountSide: side,
        rotationDeg: rotation,
        positionMil: { x: 106, y: -59, z: bottom ? -54 : 54 },
        bodyColor: { raw: 0x862b73 },
        geometry: {
            kind: 'extruded-polygon',
            heightMil: 28,
            verticesMil: [
                { x: 7 - half, y: -30 },
                { x: 7 + half, y: -30 },
                { x: 7 + half, y: 36 },
                { x: 7 - half, y: 36 }
            ]
        }
    }
    const pads = []
    for (const column of columns) {
        for (const row of [-1, 1]) {
            const point = new THREE.Vector2(
                column + 7,
                (3 + 37 * row) * (bottom ? -1 : 1)
            ).rotateAround(new THREE.Vector2(), (rotation * Math.PI) / 180)
            pads.push({
                x: board.centerX + placement.positionMil.x + point.x,
                y: board.centerY + placement.positionMil.y + point.y,
                componentIndex: 0,
                rotation: rotation + row * 90,
                [`size${face}X`]: 32,
                [`size${face}Y`]: columns.length === 1 ? 46 : 24,
                [`shape${face}`]: 2,
                [`has${face}SolderMaskOpening`]: true
            })
        }
    }
    return {
        board,
        components: [{ designator: 'A1', mountSide: side, componentIndex: 0 }],
        staticBodyPlacements: [placement],
        detail: { pads }
    }
}

/** Register detached roots as the runtime does before applying adjustments. */
function draw(scene) {
    const bodies = PcbScene3dStaticBodyFactory.buildMany(
        THREE,
        scene.staticBodyPlacements
    )
    const copper = new THREE.Group()
    const layer = new PcbScene3dSolderLayer(copper)
    layer.registerStatic(THREE, scene, bodies)
    const group = new THREE.Group()
    for (const body of bodies) group.add(body.rootGroup)
    layer.prepare()
    return { layer, group, body: bodies[0], solder: copper.children[0] }
}

test('a seated static package receives separate joints without changing its color or selection root', () => {
    const scene = sample()
    const { layer, group, body, solder } = draw(scene)
    assert.ok(solder?.visible)
    assert.equal(body.rootGroup.getObjectById(solder.id), undefined)
    assert.equal(
        body.adjustmentGroup.children[0].material.color.getHex(),
        0x862b73
    )
    const box = new THREE.Box3().setFromObject(solder)
    assert.ok(box.min.z > 40 && box.max.z < 68)
    assert.ok(box.min.y < -100 && box.max.y > -12)
    for (const [object, field, value] of [
        [group, 'visible', false],
        [body.rootGroup, 'visible', false],
        [body.adjustmentGroup.position, 'x', 9]
    ]) {
        const initial = object[field]
        object[field] = value
        layer.invalidate()
        layer.prepare()
        assert.equal(solder.visible, false)
        object[field] = initial
        layer.invalidate()
        layer.prepare()
        assert.equal(solder.visible, true)
    }
})

test('rotated and mirrored rows stay on the exposed copper and meet both package edges', () => {
    for (const side of ['top', 'bottom']) {
        const scene = sample(side, 37, [30, 0, -30])
        const { solder, body } = draw(scene)
        assert.ok(solder?.visible)
        const vertices = solder.geometry.attributes.position
        const covered = new Set()
        const sign = side === 'top' ? 1 : -1
        for (let i = 0; i < vertices.count; i++) {
            const point = new THREE.Vector3().fromBufferAttribute(vertices, i)
            assert.ok(sign * point.z > 40 && sign * point.z < 68)
            body.adjustmentGroup.worldToLocal(point)
            const column = Math.round((point.x - 7) / 30)
            const y = point.y - 3
            assert.ok(
                Math.abs(column) <= 1 &&
                    Math.abs(point.x - 7 - column * 30) <= 12
            )
            assert.ok(Math.abs(Math.abs(y) - 37) <= 16)
            if (Math.abs(y) < 33 && point.z > -10)
                covered.add([column, Math.sign(y)].join())
        }
        assert.equal(covered.size, 6)
    }
})

test('clearance is measured from the copper face on either side of the board', () => {
    for (const side of ['top', 'bottom']) {
        const scene = sample(side)
        const sign = side === 'top' ? 1 : -1
        const { positionMil, geometry } = scene.staticBodyPlacements[0]
        const base = PcbScene3dPadFactory.surfaceZ(scene.board, 0) + 3
        positionMil.z = sign * (base + geometry.heightMil / 2)
        const { solder } = draw(scene)
        assert.ok(solder?.visible)
        const box = new THREE.Box3().setFromObject(solder)
        assert.ok((sign > 0 ? box.max.z : -box.min.z) > base)
        positionMil.z += sign * 0.1
        assert.equal(draw(scene).solder, undefined)
    }
})

test('static joints require a uniquely identified, populated and visible owner and two exposed matching lands', () => {
    for (const [key, change] of [
        ['owner', { componentIndex: null }],
        ['owner', { mountSide: 'bottom' }],
        ['owner', { doNotPopulate: true }],
        ['owner', { body: { family: 'test-point' } }],
        ['placement', { componentIndex: 9 }],
        ['placement', { bodyOpacity: 0.6 }],
        ['placement', { dnp: true }],
        ['pad', { componentIndex: 1 }],
        ['pad', { componentIndex: null }],
        ['pad', { componentIndex: -1 }],
        ['pad', { isSolderMaskOnly: true }],
        ['pad', { isTestPoint: true }],
        ['pad', { hasTopSolderMaskOpening: false }],
        ['pad', { holeDiameter: 8 }],
        ['pad', { rotation: 35 }]
    ]) {
        const scene = sample()
        const targets = {
            owner: scene.components[0],
            placement: scene.staticBodyPlacements[0],
            pad: scene.detail.pads[0]
        }
        Object.assign(targets[key], change)
        assert.equal(
            draw(scene).solder,
            undefined,
            JSON.stringify([key, change])
        )
    }
    const scene = sample()
    scene.components.push({ ...scene.components[0], componentIndex: 2 })
    assert.equal(draw(scene).solder, undefined)
    scene.components = [null]
    assert.equal(draw(scene).solder, undefined)
    scene.components = null
    assert.equal(draw(scene).solder, undefined)
})

test('an externally modelled owner never gets a second set of joints from a static body', () => {
    const scene = sample()
    scene.externalPlacements = [{ designator: 'A1', externalModel: {} }]
    assert.equal(draw(scene).solder, undefined)
})

test('incidental, buried, mismatched and elevated contact patterns stay bare', () => {
    for (const change of [
        ({ pads }) => {
            pads[0].y = pads[1].y
        },
        ({ pads }) => {
            pads[0].y += 29
        },
        ({ pads }) => {
            pads[0].y -= 15
        },
        ({ pads }) => pads.push({ ...pads[0] }),
        ({ pads }) =>
            pads.forEach((pad) => {
                pad.sizeTopY = 6
            }),
        ({ body }) => {
            body.positionMil.z += 12
        },
        ({ body }) => {
            body.geometry.verticesMil[1].x += 10
        }
    ]) {
        const scene = sample()
        change({ pads: scene.detail.pads, body: scene.staticBodyPlacements[0] })
        assert.equal(draw(scene).solder, undefined, String(change))
    }
    const scene = sample('top', 0, [-30, 0, 30])
    scene.detail.pads[0].x += 14
    assert.equal(draw(scene).solder, undefined)
})

/** Require actual raised geometry on every expected land, in the land's axes. */
function assertWetted(scene) {
    const { solder } = draw(scene)
    assert.ok(solder?.visible)
    const {
        board,
        detail,
        staticBodyPlacements: [body]
    } = scene
    const base = Math.abs(body.positionMil.z) - body.geometry.heightMil / 2
    const face = body.mountSide === 'bottom' ? 'Bottom' : 'Top'
    const position = solder.geometry.attributes.position
    for (const pad of detail.pads) {
        const angle = (pad.rotation * Math.PI) / 180
        const c = Math.cos(angle)
        const s = Math.sin(angle)
        let contact = false
        for (let i = 0; i < position.count; i++) {
            if (Math.abs(position.getZ(i)) <= base + 0.1) continue
            const x = position.getX(i) + board.centerX - pad.x
            const y = position.getY(i) + board.centerY - pad.y
            if (
                Math.abs(c * x + s * y) < pad[`size${face}X`] / 2 &&
                Math.abs(c * y - s * x) < pad[`size${face}Y`] / 2
            ) {
                contact = true
                break
            }
        }
        assert.ok(contact, `missing contact at ${pad.x}, ${pad.y}`)
    }
}

test('land overlap keeps row ends at corners despite rounding, rotation and underside mirroring', () => {
    for (const side of ['top', 'bottom']) {
        for (const rotation of [0, 29, 90]) {
            const scene = sample(side, rotation, [-48.01, -16, 16, 48])
            for (const pad of scene.detail.pads)
                pad[side === 'top' ? 'sizeTopY' : 'sizeBottomY'] = 13
            assertWetted(scene)
        }
    }
})

test('closed and corner-clipped packages support opposing rows on both axes', () => {
    for (const bevel of [0, 10]) {
        const scene = sample('top', 0, [-30, 0, 30])
        const { positionMil, geometry } = scene.staticBodyPlacements[0]
        const outline = geometry.verticesMil
        if (bevel) {
            const { x, y } = outline.shift()
            outline.unshift({ x, y: y + bevel }, { x: x + bevel, y })
        }
        outline.push({ ...outline[0] })
        for (const dx of [-53, 53]) {
            for (const dy of [-10, 10]) {
                scene.detail.pads.push({
                    ...scene.detail.pads[0],
                    x: scene.board.centerX + positionMil.x + 7 + dx,
                    y: scene.board.centerY + positionMil.y + 3 + dy,
                    rotation: 0,
                    sizeTopX: 24,
                    sizeTopY: 16
                })
            }
        }
        assertWetted(scene)
        outline.reverse()
        assertWetted(scene)
    }
})

test('an authored standoff allows a raised pair of terminal rows within solder reach', () => {
    for (const side of ['top', 'bottom']) {
        const scene = sample(side, 13, [-30, 0, 30])
        const { positionMil, geometry } = scene.staticBodyPlacements[0]
        const sign = side === 'top' ? 1 : -1
        positionMil.z += sign * 7
        assert.equal(draw(scene).solder, undefined)
        geometry.standoffHeightMil = 7
        assertWetted(scene)
        geometry.standoffHeightMil = 24
        positionMil.z += sign * 17
        assert.equal(draw(scene).solder, undefined)
    }
})

test('independent endpoint rounding preserves opposing rows on nearly rectangular bodies', () => {
    const scene = sample('top', 17, [-30, 0, 30])
    const outline = scene.staticBodyPlacements[0].geometry.verticesMil
    outline[1].y += 0.8
    outline[2].y += 0.3
    assertWetted(scene)
})
