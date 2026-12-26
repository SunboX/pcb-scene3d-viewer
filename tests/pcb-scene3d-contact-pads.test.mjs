import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dGeneratedGeometryBuilder } from '../src/PcbScene3dGeneratedGeometryBuilder.mjs'
import { PcbScene3dContactPads } from '../src/PcbScene3dContactPads.mjs'

/** Make a model part at an arbitrary height, with a centered XY footprint. */
function part(x, y, width = 4, depth = 4) {
    return new THREE.Box3().setFromCenterAndSize(
        new THREE.Vector3(x, y, 150),
        new THREE.Vector3(width, depth, 10)
    )
}

/** Index synthetic pads in a board frame with a nonzero origin. */
function lookup(...pads) {
    return new PcbScene3dContactPads({
        board: { centerX: 500, centerY: 300 },
        detail: { pads: pads.map((pad) => ({ x: 500, y: 300, ...pad })) }
    })
}

test('rotated lands use the offset and size of each face in centered board coordinates', () => {
    const pads = lookup({
        x: 540,
        y: 320,
        rotation: 90,
        sizeTopX: 30,
        sizeTopY: 8,
        offsetTopX: 30,
        offsetTopY: 0,
        sizeBottomX: 8,
        sizeBottomY: 30,
        offsetBottomX: 0,
        offsetBottomY: 20
    })
    assert.equal(pads.matches(part(40, 61), 'top'), true)
    assert.equal(pads.matches(part(51, 50), 'top'), false)
    assert.equal(pads.matches(part(40, 61), 'bottom'), false)
    assert.equal(pads.matches(part(9, 20), 'bottom'), true)
    assert.equal(pads.matches(part(20, 31), 'bottom'), false)
})

test('only exposed faces with copper identify contacts, including through pins', () => {
    const pads = lookup(
        { sizeMidX: 40, sizeMidY: 40, holeDiameter: 20 },
        { x: 600, holeDiameter: 25 },
        { x: 700, sizeTopX: 20, sizeTopY: 20, hasTopSolderMaskOpening: false },
        { x: 800, sizeMidX: 20, sizeMidY: 20, layerId: 32 },
        {
            x: 900,
            sizeMidX: 20,
            sizeMidY: 20,
            hasTopPasteMaskOpening: true,
            hasBottomPasteMaskOpening: false
        }
    )
    for (const side of ['top', 'bottom']) {
        assert.equal(pads.matches(part(0, 0), side), true)
        assert.equal(pads.matches(part(100, 0), side), false)
        assert.equal(pads.matches(part(200, 0), side), false)
        assert.equal(pads.matches(part(300, 0), side), side === 'bottom')
    }
    assert.equal(pads.matches(part(400, 0), 'top'), true)
    assert.equal(pads.matches(part(400, 0), 'bottom'), false)
    assert.equal(
        new PcbScene3dContactPads({}).matches(part(0, 0), 'top'),
        false
    )
})

test('a narrow bent lead can reach its land but the housing spanning a row cannot', () => {
    const pads = lookup(
        ...[480, 500, 520].map((x) => ({
            x,
            sizeTopX: 12,
            sizeTopY: 24
        }))
    )
    assert.equal(pads.matches(part(0, 20, 8, 42), 'top'), true)
    assert.equal(pads.matches(part(0, 32, 8, 42), 'top'), false)
    assert.equal(pads.matches(part(0, 0, 55, 34), 'top'), false)
    assert.equal(pads.matches(new THREE.Box3(), 'top'), false)
})

test('diagonal, round and custom land outlines exclude empty corners and cutouts', () => {
    const pads = lookup(
        { rotation: 45, sizeTopX: 60, sizeTopY: 8 },
        { x: 600, sizeTopX: 40, sizeTopY: 40, shapeTop: 1 },
        {
            x: 700,
            sizeTopX: 40,
            sizeTopY: 40,
            outlineRegions: [
                [
                    [
                        [-20, -20],
                        [20, -20],
                        [20, 20],
                        [-20, 20]
                    ],
                    [
                        [-6, -6],
                        [-6, 6],
                        [6, 6],
                        [6, -6]
                    ]
                ]
            ]
        }
    )
    assert.equal(pads.matches(part(15, 15), 'top'), true)
    assert.equal(pads.matches(part(15, -15), 'top'), false)
    assert.equal(pads.matches(part(117, 17), 'top'), false)
    assert.equal(pads.matches(part(200, 0), 'top'), false)
    assert.equal(pads.matches(part(213, 0), 'top'), true)
})

test('a broad lookup retains intersecting lands while contact matching picks the nearest fitting one', () => {
    const pads = lookup(
        { x: 492, sizeTopX: 24, sizeTopY: 24, shapeTop: 2 },
        { x: 508, sizeTopX: 24, sizeTopY: 24, shapeTop: 2 }
    )
    const query = part(0, 0, 75, 30)
    const lands = pads.query(query, 'top')
    assert.equal(lands.length, 2)
    assert.equal(pads.match(query, 'top'), null)
    for (const land of lands) {
        assert.equal(land.drill, null)
        assert.equal(pads.match(part(land.x / 4, 0), 'top'), land)
    }
    assert.deepEqual(pads.query(query, 'bottom'), [])
    assert.deepEqual(pads.query(new THREE.Box3(), 'top'), [])
})

test('the drill follows the board offset and slot angle independently of the rotated copper', () => {
    const pad = {
        x: 520,
        y: 310,
        rotation: 90,
        sizeMidX: 60,
        sizeMidY: 50,
        offsetTopX: 5,
        offsetTopY: -3,
        holeShape: 2,
        holeDiameter: 12,
        holeSlotLength: 18,
        holeOffsetX: -4,
        holeOffsetY: 2,
        holeRotation: 25
    }
    const pads = new PcbScene3dContactPads({
        board: { centerX: 500, centerY: 300, thicknessMil: 60 },
        detail: { pads: [pad] }
    })
    for (const side of ['top', 'bottom']) {
        const land = pads.match(part(16, 12), side)
        assert.equal(land.pad, pad)
        assert.equal(land.side, side)
        assert.equal(land.spec.hasHole, true)
        assert.equal(land.spec.width, 60)
        assert.equal(land.x, 23)
        assert.equal(land.y, 15)
        assert.equal(land.drill.x, 16)
        assert.equal(land.drill.y, 12)
        assert.equal(land.drill.shape, 'pill')
        assert.equal(land.drill.diameter, 12)
        assert.equal(land.drill.slotLength, 18)
        assert.equal(land.drill.rotationDeg, 25)
        assert.ok(Math.abs(land.z - 31.19) < 1e-6)
    }
})

test('stacked contact heights agree with the outer faces drawn by the copper builder', () => {
    const scene = {
        board: {
            centerX: 500,
            centerY: 300,
            widthMil: 1000,
            heightMil: 600,
            thicknessMil: 31.5
        },
        detail: {
            pads: [
                { x: 500, y: 300, sizeTopX: 42, sizeTopY: 20, rotation: 45 },
                { x: 500, y: 300, sizeMidX: 20, sizeMidY: 14, rotation: 90 }
            ]
        }
    }
    const pads = new PcbScene3dContactPads(scene)
    const copper = PcbScene3dGeneratedGeometryBuilder.build(
        THREE,
        'copper',
        scene
    )
    const bounds = new THREE.Box3().setFromObject(copper)
    const top = pads.match(part(0, 0), 'top')
    const bottom = pads.match(part(0, 0), 'bottom')
    assert.equal(top.pad, scene.detail.pads[1])
    assert.equal(bottom.pad, top.pad)
    assert.ok(Math.abs(top.z - bottom.z - 0.04) < 1e-6)
    assert.ok(Math.abs(top.z - bounds.max.z) < 1e-5)
    assert.ok(Math.abs(bottom.z + bounds.min.z) < 1e-5)
})
