import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dFallbackBodyFactory } from '../src/PcbScene3dFallbackBodyFactory.mjs'
import { PcbScene3dPadFactory } from '../src/PcbScene3dPadFactory.mjs'
import { PcbScene3dSolderLayer } from '../src/PcbScene3dSolderLayer.mjs'
import { PcbScene3dStaticBodyFactory } from '../src/PcbScene3dStaticBodyFactory.mjs'

const board = { thicknessMil: 60, centerX: 120, centerY: 210 }
const copper = PcbScene3dPadFactory.surfaceZ(board, 0)
const scene = {
    board,
    detail: {
        pads: [
            {
                name: '1',
                componentIndex: 2,
                x: board.centerX + 8,
                y: board.centerY - 5,
                holeDiameter: 18,
                isPlated: true,
                sizeMidX: 42,
                sizeMidY: 42
            }
        ]
    }
}

/** Measure rendered vertices along the outward normal, in board coordinates. */
function extent(root, sign) {
    root.updateWorldMatrix(true, true)
    const box = new THREE.Box3().setFromObject(root, true)
    return sign > 0 ? [box.min.z, box.max.z] : [-box.max.z, -box.min.z]
}

/** Compare mil coordinates after Float32 storage of vertices. */
function close(value, expected) {
    assert.ok(
        Math.abs(value - expected) < 0.0001,
        `${value} should equal ${expected}`
    )
}

/** Construct a local static body at an explicit board-space height. */
function solid(sign, bottom, height = 28, radius = 30) {
    return {
        componentKey: 'part-a',
        mountSide: sign === 1 ? 'top' : 'bottom',
        positionMil: { x: 8, y: -5, z: sign * (bottom + height / 2) },
        geometry: { kind: 'cylinder', radiusMil: radius, heightMil: height }
    }
}

test('multipart static cases seat once on copper while preserving standoffs, upper solids and adjustments', () => {
    for (const sign of [-1, 1]) {
        for (const base of [30, copper, copper + 1.5]) {
            const foot = solid(sign, base + 2)
            foot.geometry.standoffHeightMil = 2
            const lid = solid(sign, base + 30, 7)
            const before = structuredClone([lid, foot])
            const [cover, body] = PcbScene3dStaticBodyFactory.buildMany(
                THREE,
                [lid, foot],
                scene
            )
            close(extent(body.rootGroup, sign)[0], copper + 2)
            close(extent(cover.rootGroup, sign)[0], copper + 30)
            assert.equal(body.adjustmentGroup.position.z, 0)
            body.adjustmentGroup.position.z = 4
            close(extent(body.rootGroup, sign)[0], copper + 6)
            assert.deepEqual([lid, foot], before)
        }
    }
})

test('short through pins stay connected to the housing and retain the far-side solder fillet', () => {
    for (const sign of [-1, 1]) {
        const pin = solid(sign, -32, 77, 6)
        const housing = solid(sign, 30)
        const parts = PcbScene3dStaticBodyFactory.buildMany(
            THREE,
            [pin, housing],
            scene
        )
        const [tip, shoulder] = extent(parts[0].rootGroup, sign)
        close(tip, -32)
        close(shoulder, copper + 15)
        close(extent(parts[1].rootGroup, sign)[0], copper)
        const copperGroup = new THREE.Group()
        const layer = new PcbScene3dSolderLayer(copperGroup)
        layer.registerStatic(
            THREE,
            {
                ...scene,
                components: [{ componentKey: 'part-a', componentIndex: 2 }]
            },
            parts
        )
        const models = new THREE.Group()
        for (const part of parts) models.add(part.rootGroup)
        layer.prepare()
        const [solder] = copperGroup.children
        assert.ok(solder?.visible)
        const [low, high] = extent(solder, sign)
        assert.ok(low < -copper && low > tip && high > copper)
    }
})

/** A procedural package with optional generated accessories. */
function fallback(sign, family, footprintModel, sceneDescription = scene) {
    const component = {
        designator: 'D1',
        mountSide: sign === 1 ? 'top' : 'bottom',
        positionMil: { x: 8, y: -5, z: sign * 70 },
        body: {
            family,
            sizeMil: { width: 46, depth: 46, height: 80 },
            footprintModel
        }
    }
    return PcbScene3dFallbackBodyFactory.build(THREE, component, {
        sceneDescription
    })
}

test('generated end caps and upright round bodies touch copper on the mounted face', () => {
    for (const sign of [-1, 1]) {
        const passive = fallback(sign, 'chip', { style: 'passive-chip' })
        close(extent(passive.rootGroup, sign)[0], copper)
        const round = fallback(sign, 'radial-capacitor')
        const [bottom, top] = extent(round.rootGroup, sign)
        close(bottom, copper)
        close(top, copper + 80)
    }
})

test('generated headers use the housing as support and preserve the original pin depth', () => {
    for (const sign of [-1, 1]) {
        const model = {
            style: 'pin-header',
            rowCount: 1,
            pinCount: 2,
            pinPitchMil: 90
        }
        const before = fallback(sign, 'chip', model, { board })
        const after = fallback(sign, 'chip', model)
        const [housing, ...pins] = after.adjustmentGroup.children[0].children
        close(extent(housing, sign)[0], copper)
        assert.equal(pins.length, 2)
        for (const pin of pins) {
            const [tip, shoulder] = extent(pin, sign)
            close(tip, extent(before.rootGroup, sign)[0])
            assert.ok(shoulder > copper)
        }
    }
})

test('boards without copper and distant authored placements keep their original coordinates', () => {
    const [base] = PcbScene3dStaticBodyFactory.buildMany(
        THREE,
        [solid(1, 30)],
        { board }
    )
    close(extent(base.rootGroup, 1)[0], 30)
    close(extent(fallback(-1, 'chip', null, { board }).rootGroup, -1)[0], 30)
    const [raised] = PcbScene3dStaticBodyFactory.buildMany(
        THREE,
        [solid(1, 65)],
        scene
    )
    close(extent(raised.rootGroup, 1)[0], 65)
})
