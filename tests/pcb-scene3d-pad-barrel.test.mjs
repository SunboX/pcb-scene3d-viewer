import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dGeneratedGeometryBuilder } from '../src/PcbScene3dGeneratedGeometryBuilder.mjs'
import { PcbScene3dGeometryTransfer } from '../src/PcbScene3dGeometryTransfer.mjs'

/** Render and transfer the combined copper just as the worker does. */
function copperOf(pads) {
    const source = PcbScene3dGeneratedGeometryBuilder.build(THREE, 'copper', {
        board: { widthMil: 800, heightMil: 400, thicknessMil: 62 },
        detail: { pads }
    })
    const { payload, transferables } =
        PcbScene3dGeometryTransfer.serialize(source)
    const copper = PcbScene3dGeometryTransfer.deserialize(
        THREE,
        structuredClone(payload, { transfer: transferables })
    )
    copper.updateMatrixWorld(true)
    return copper
}

/** Measure the nearest metal on the selected face, in centered board coordinates. */
function sample(copper, x, y, side) {
    const ray = new THREE.Raycaster(
        new THREE.Vector3(x, y, side * 100),
        new THREE.Vector3(0, 0, -side)
    )
    return ray.intersectObject(copper)[0]
}

/** Use dissimilar contours on top and bottom, with an offset drill. */
function drilledPad(x) {
    return {
        x,
        y: 0,
        rotation: 23,
        shapeTop: 1,
        sizeTopX: 88,
        sizeTopY: 88,
        shapeBottom: 2,
        sizeBottomX: 74,
        sizeBottomY: 96,
        holeDiameter: 36,
        holeOffsetX: 3,
        holeOffsetY: -2
    }
}

test('plated holes meet the pad at every angle after instancing and transfer', () => {
    const copper = copperOf([drilledPad(-110), drilledPad(110)])
    for (const side of [1, -1]) {
        const x = -107
        const y = -2
        assert.equal(sample(copper, x, y, side), undefined)
        const land = sample(copper, x + 24, y, side)
        const sleeve = sample(copper, x + 16, y, side)
        assert.ok(sleeve.object.isInstancedMesh)
        assert.ok(Math.abs(land.point.z - sleeve.point.z) < 1e-5)
        for (const key of ['color', 'metalness', 'roughness']) {
            assert.deepEqual(
                sleeve.object.material[key],
                land.object.material[key]
            )
        }
        for (let i = 0; i < 180; ++i) {
            const angle = (i * Math.PI) / 90
            for (const r of [17.8, 17.99, 18.01]) {
                const hit = sample(
                    copper,
                    x + r * Math.cos(angle),
                    y + r * Math.sin(angle),
                    side
                )
                assert.ok(hit && Math.abs(land.point.z - hit.point.z) < 1e-5)
            }
        }
    }
})

test('each sleeve end follows its own pad height when only one face is stacked', () => {
    const extra = { x: 0, y: 0, layerId: 1, sizeTopX: 58, sizeTopY: 58 }
    const copper = copperOf([extra, { ...extra }, drilledPad(0)])
    const top = sample(copper, 34, -2, 1)
    const bottom = sample(copper, 34, -2, -1)
    assert.ok(top.point.z > -bottom.point.z)
    for (const land of [top, bottom]) {
        const end = sample(copper, 19, -2, Math.sign(land.point.z))
        assert.ok(Math.abs(end.point.z - land.point.z) < 1e-5)
    }
})
