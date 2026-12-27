import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dContactPads } from '../src/PcbScene3dContactPads.mjs'
import { PcbScene3dFallbackBodyFactory } from '../src/PcbScene3dFallbackBodyFactory.mjs'
import { PcbScene3dPadFactory } from '../src/PcbScene3dPadFactory.mjs'
import { PcbScene3dSolderJoints } from '../src/PcbScene3dSolderJoints.mjs'
import { PcbScene3dSolderLayer } from '../src/PcbScene3dSolderLayer.mjs'

const board = { centerX: 320, centerY: 260, thicknessMil: 60 }
const copperZ = PcbScene3dPadFactory.surfaceZ(board, 0)

/** A named, unconnected terminal on a footprint with no authored model. */
function sample(side = 'top') {
    const face = side === 'top' ? 'Top' : 'Bottom'
    const component = {
        designator: 'D1',
        componentKey: 'part-a',
        componentIndex: 5,
        mountSide: side,
        positionMil: { x: 19, y: -22, z: side === 'top' ? 45 : -45 },
        rotationDeg: 0,
        body: {
            family: 'generic',
            sizeMil: { width: 40, depth: 30, height: 30 }
        }
    }
    const pad = {
        name: '1',
        x: board.centerX + 19,
        y: board.centerY - 22,
        componentIndex: component.componentIndex,
        [`size${face}X`]: 36,
        [`size${face}Y`]: 20,
        [`shape${face}`]: 2,
        [`has${face}SolderMaskOpening`]: true
    }
    return { board, components: [component], detail: { pads: [pad] } }
}

/** Register a footprint with its optional placeholder turned off. */
function render(scene) {
    const [component] = scene.components
    const { rootGroup, adjustmentGroup } = PcbScene3dFallbackBodyFactory.build(
        THREE,
        component
    )
    rootGroup.visible = false
    const copper = new THREE.Group()
    const layer = new PcbScene3dSolderLayer(copper)
    const roots = new Map([[component.componentKey, new Set([rootGroup])]])
    layer.registerStatic(THREE, scene, [], roots)
    layer.prepare()
    return { mesh: copper.children[0], layer, adjustmentGroup }
}

/** Check the triangle winding and probe the exposed surface from outside the board. */
function surface(mesh, side) {
    assert.ok(mesh?.visible)
    const sign = side === 'top' ? 1 : -1
    const {
        index,
        attributes: { position }
    } = mesh.geometry
    const normal = new THREE.Vector3()
    let area = 0
    for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((j) =>
            new THREE.Vector3().fromBufferAttribute(position, index.getX(i + j))
        )
        for (const point of [a, b, c]) {
            assert.ok(sign * point.z > board.thicknessMil / 2)
        }
        normal.crossVectors(b.sub(a), c.sub(a))
        // Custom pads may also have vertical walls at a cutout.
        assert.ok(normal.lengthSq() > 0, `degenerate triangle ${i / 3}`)
        assert.ok(
            normal.z * sign >= 0,
            `inverted triangle ${i / 3} near ${a.toArray()}`
        )
        area += (normal.z * sign) / 2
    }
    assert.ok(area > 0)
    return (x, y) => {
        const ray = new THREE.Raycaster(
            new THREE.Vector3(x, y, sign * 100),
            new THREE.Vector3(0, 0, -sign),
            0,
            100
        )
        return ray
            .intersectObject(mesh)
            .some(({ point }) => sign * point.z > copperZ)
    }
}

test('named terminals without a model follow the rotated mask opening on either face', () => {
    for (const side of ['top', 'bottom']) {
        const scene = sample(side)
        Object.assign(scene.detail.pads[0], {
            rotation: 90,
            [side === 'top' ? 'offsetTopX' : 'offsetBottomX']: 5,
            effectiveSolderMaskExpansion: -2
        })
        const hit = surface(render(scene).mesh, side)
        assert.ok(hit(19, -17))
        assert.ok(hit(19, -4))
        assert.ok(!hit(28, -17))
        assert.ok(!hit(19, -34))
    }
})

test('deposits follow model visibility, component hiding and manual adjustment independently of placeholders', () => {
    const scene = sample()
    const { mesh, layer, adjustmentGroup } = render(scene)
    assert.ok(mesh.visible)
    const check = (expected, hidden = [], models = true) => {
        layer.invalidate()
        layer.prepare(new Set(hidden), models)
        assert.equal(mesh.visible, expected)
    }
    check(false, ['part-a'])
    check(true, ['part-b'])
    check(false, [], false)
    adjustmentGroup.position.x = 2
    check(false)
    adjustmentGroup.position.x = 0
    check(true)
})

test('an irregular pad keeps its cutout and the gap to a separate island when turned over', () => {
    for (const side of ['top', 'bottom']) {
        const scene = sample(side)
        const face = side === 'top' ? 'Top' : 'Bottom'
        Object.assign(scene.detail.pads[0], {
            rotation: 90,
            [`size${face}X`]: 48,
            [`size${face}Y`]: 32,
            outlineRegions: [
                [
                    [
                        [-24, -16],
                        [24, -16],
                        [24, 0],
                        [4, 0],
                        [4, 16],
                        [-24, 16]
                    ],
                    [
                        [-14, -4],
                        [-14, 4],
                        [-6, 4],
                        [-6, -4]
                    ]
                ],
                [
                    [
                        [12, 6],
                        [20, 6],
                        [20, 13],
                        [12, 13]
                    ]
                ]
            ]
        })
        const hit = surface(render(scene).mesh, side)
        const wet = (x, y) => hit(19 - y, -22 + x)
        assert.ok(wet(-19, 0) && wet(15, -8) && wet(16, 9))
        assert.ok(!wet(-10, 0) && !wet(8, 8) && !wet(16, 3))
    }
})

test('pad completion excludes omitted components, unexposed copper and mechanical features', () => {
    for (const patch of [
        { dnp: true },
        { populated: false },
        { isTestPoint: true }
    ]) {
        const scene = sample()
        Object.assign(scene.components[0], patch)
        assert.equal(render(scene).mesh, undefined)
    }
    for (const patch of [
        { doNotPopulate: true },
        { componentIndex: 2 },
        { name: '' },
        { isFiducial: true },
        { isMechanical: true },
        { hasTopSolderMaskOpening: false },
        { hasTopPasteMaskOpening: false },
        { holeDiameter: 10, isPlated: false },
        {
            sizeBottomX: 36,
            sizeBottomY: 20,
            hasBottomSolderMaskOpening: true,
            hasTopPasteMaskOpening: true,
            hasBottomPasteMaskOpening: true
        }
    ]) {
        const scene = sample()
        Object.assign(scene.detail.pads[0], patch)
        assert.equal(render(scene).mesh, undefined, JSON.stringify(patch))
    }
})

test('detached registration dots remain bare while repeated round terminals inside the field are wetted', () => {
    const scene = sample()
    const { pads } = scene.detail
    pads.push({ ...pads[0], name: '3', y: board.centerY + 48 })
    const dot = {
        ...pads[0],
        name: '2',
        shapeTop: 1,
        sizeTopX: 12,
        sizeTopY: 12
    }
    for (const [x, y] of [
        [-60, -80],
        [10, 28],
        [70, 60]
    ]) {
        pads.push({ ...dot, x: board.centerX + x, y: board.centerY + y })
    }
    const hit = surface(render(scene).mesh, 'top')
    assert.ok(hit(19, -22) && hit(10, 28) && hit(19, 48))
    assert.ok(!hit(-60, -80) && !hit(70, 60))
})

/** A single through terminal with a visible annulus on both faces. */
function through(side) {
    const scene = sample(side)
    Object.assign(scene.detail.pads[0], {
        sizeTopX: 40,
        sizeTopY: 40,
        shapeTop: 1,
        sizeBottomX: 40,
        sizeBottomY: 40,
        shapeBottom: 1,
        hasTopSolderMaskOpening: true,
        hasBottomSolderMaskOpening: true,
        holeDiameter: 18,
        isPlated: true
    })
    return scene
}

test('a plated terminal without a pin stays open on both faces', () => {
    for (const side of ['top', 'bottom']) {
        const scene = through(side)
        const [pad] = scene.detail.pads
        pad.netIndex = 0
        assert.equal(render(scene).mesh, undefined)
        Object.assign(pad, { holeShape: 2, holeSlotLength: 30, rotation: 45 })
        assert.equal(render(scene).mesh, undefined)
    }
})

test('an empty mixed footprint gets deposits only on exposed surface pads', () => {
    for (const side of ['top', 'bottom']) {
        const scene = through(side)
        const [smd] = sample(side).detail.pads
        scene.detail.pads.push({ ...smd, x: smd.x + 60 })
        const hit = surface(render(scene).mesh, side)
        assert.ok(hit(79, -22))
        assert.ok(!hit(19, -22) && !hit(31, -22))
    }
})

test('a surface deposit follows the remaining copper around a separate drill', () => {
    for (const side of ['top', 'bottom']) {
        const scene = through(side)
        const [smd] = sample(side).detail.pads
        scene.detail.pads.push({ ...smd, y: smd.y + 14, rotation: 90 })
        const hit = surface(render(scene).mesh, side)
        assert.ok(!hit(19, -22) && !hit(19, -15))
        assert.ok(hit(19, -8) && hit(19, 3))
    }
})

test('only a complete pin section produces a through-hole fillet', () => {
    const pads = new PcbScene3dContactPads(through('top'))
    const lands = pads.owned(5)
    const land = lands.find((face) => face.side === 'bottom')
    const joints = new PcbScene3dSolderJoints(5)
    const section = [
        [-4, -4],
        [4, -4],
        [4, 4],
        [-4, 4]
    ].map(([x, y]) => ({
        x: land.x + x,
        y: land.y + y
    }))
    for (let i = 0; i < 3; i++)
        joints.addPin(land, [section[i], section[i + 1]], 16)
    assert.equal(joints.build(THREE), null)
    assert.equal(joints.build(THREE, lands), null)
    joints.addPin(land, [section[3], section[0]], 16)
    const fillet = surface(joints.build(THREE, lands), 'bottom')
    assert.ok(!fillet(19, -22) && fillet(31, -22))
})

test('two meshes that supply complementary halves of a pin still form one joint', () => {
    const pads = new PcbScene3dContactPads(through('top'))
    const land = pads.owned(5).find((face) => face.side === 'bottom')
    const joints = new PcbScene3dSolderJoints(5)
    const halves = [{}, {}]
    const corners = [
        [-4, -4],
        [4, -4],
        [4, 4],
        [-4, 4]
    ].map(([x, y]) => ({
        x: land.x + x,
        y: land.y + y
    }))
    for (let i = 0; i < 4; i++) {
        joints.addPin(
            land,
            [corners[i], corners[(i + 1) % 4]],
            16,
            halves[i >> 1]
        )
    }
    const mesh = joints.build(THREE)
    assert.ok(mesh?.isMesh)
    const hit = surface(mesh, 'bottom')
    assert.ok(!hit(19, -22) && hit(31, -22))
})
