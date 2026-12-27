import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dRuntimeSurfaceArtworkLoader } from '../src/PcbScene3dRuntimeSurfaceArtworkLoader.mjs'
import { PcbScene3dViewCompensation } from '../src/PcbScene3dViewCompensation.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

/** Load real deferred artwork, with the same board origin for both faces. */
async function render(board, detail) {
    const groups = new Map([
        ['silkscreen', new THREE.Group()],
        ['paste', new THREE.Group()]
    ])
    await PcbScene3dRuntimeSurfaceArtworkLoader.loadAll({
        three: THREE,
        groups,
        sceneDescription: { board: { thicknessMil: 60, ...board }, detail },
        normalizePoint: (x, y) => ({
            x: x - (board.centerX ?? 0),
            y: y - (board.centerY ?? 0)
        }),
        shouldContinue: () => true
    })
    for (const group of groups.values()) group.updateMatrixWorld(true)
    return { ink: groups.get('silkscreen'), paste: groups.get('paste') }
}

/** Sample only the requested face, stopping the ray at the board midplane. */
function sample(group, sign, x, y) {
    const ray = new THREE.Raycaster(
        new THREE.Vector3(x, y, sign * 100),
        new THREE.Vector3(0, 0, -sign),
        0,
        100
    )
    return ray.intersectObject(group)[0]
}

/** Generate the straight segments of a closed polygon in source coordinates. */
function outline(points) {
    return points.map(({ x, y }, i) => {
        const next = points[(i + 1) % points.length]
        return { type: 'line', x1: x, y1: y, x2: next.x, y2: next.y }
    })
}

test('outside lettering disappears from the 3D ink without changing the source text', async () => {
    const label = {
        text: 'R3',
        x: 0,
        y: 0,
        height: 15,
        strokeWidth: 3,
        hAlign: 'center',
        vAlign: 'center'
    }
    const detail = {
        silkscreen: {
            top: { texts: [label, { ...label, y: 90 }] },
            bottom: { texts: [label, { ...label, y: -90 }] }
        }
    }
    const original = structuredClone(detail)
    const full = await render({ widthMil: 120, heightMil: 240 }, detail)
    const clipped = await render({ widthMil: 120, heightMil: 60 }, detail)
    const before = new THREE.Box3().setFromObject(full.ink, true)
    const after = new THREE.Box3().setFromObject(clipped.ink, true)
    assert.ok(before.min.y < -70 && before.max.y > 70)
    assert.ok(after.min.y > -30 && after.max.y < 30)
    assert.ok(after.min.z < 0 && after.max.z > 0)
    assert.deepEqual(detail, original)
})

test('crossing strokes and their raised rims stop at the board edge while paste continues', async () => {
    const artwork = {
        tracks: [{ x1: -90, y1: 29, x2: 90, y2: 29, width: 8 }]
    }
    const sides = { top: artwork, bottom: artwork }
    const { ink, paste } = await render(
        { widthMil: 120, heightMil: 60 },
        { silkscreen: sides, paste: sides }
    )
    for (const sign of [-1, 1]) {
        assert.ok(sample(ink, sign, -59.9, 29))
        assert.ok(sample(ink, sign, 59.9, 29))
        assert.ok(sample(ink, sign, 5, 29.9))
        for (const [x, y] of [
            [-60.1, 29],
            [60.1, 29],
            [5, 30.1]
        ]) {
            assert.ok(sample(paste, sign, x, y))
            assert.ok(!sample(ink, sign, x, y))
        }
    }
})

test('a fill spanning a concave outline respects the notch and an offset cutout on both faces', async () => {
    const board = {
        widthMil: 100,
        heightMil: 80,
        centerX: 230,
        centerY: 130,
        segments: outline([
            { x: 180, y: 90 },
            { x: 280, y: 90 },
            { x: 280, y: 170 },
            { x: 242, y: 170 },
            { x: 242, y: 140 },
            { x: 218, y: 140 },
            { x: 218, y: 170 },
            { x: 180, y: 170 }
        ]),
        cutouts: [{ points: PolygonFixtures.rectangle(198, 150, 208, 160) }]
    }
    const face = {
        fills: [{ points: PolygonFixtures.rectangle(160, 80, 300, 180) }]
    }
    const { ink } = await render(board, {
        silkscreen: { top: face, bottom: face }
    })
    for (const sign of [-1, 1]) {
        assert.ok(sample(ink, sign, 49.9, 25))
        assert.ok(!sample(ink, sign, 50.1, 25))
        assert.ok(sample(ink, sign, 0, 9.9))
        assert.ok(!sample(ink, sign, 0, 10.1))
        assert.ok(sample(ink, sign, -27, 19.9))
        assert.ok(!sample(ink, sign, -27, 25))
        assert.ok(sample(ink, sign, -27, -25))
        assert.ok(sample(ink, sign, 0, -25))
    }
})

test('batched ink spans separate board pieces without bridging the gap', async () => {
    const board = {
        widthMil: 200,
        heightMil: 220,
        contours: [
            {
                segments: outline(
                    PolygonFixtures.rectangle(-100, -110, -20, 110)
                )
            },
            { segments: outline(PolygonFixtures.rectangle(20, -110, 100, 110)) }
        ]
    }
    const tracks = Array.from({ length: 52 }, (_, i) => ({
        x1: -120,
        y1: 4 * i - 102,
        x2: 120,
        y2: 4 * i - 102,
        width: 2
    }))
    const { ink } = await render(board, { silkscreen: { top: { tracks } } })
    for (const y of [-102, 102]) {
        assert.ok(sample(ink, 1, -60, y))
        assert.ok(sample(ink, 1, 60, y))
        assert.ok(!sample(ink, 1, 0, y))
        assert.ok(!sample(ink, 1, 105, y))
    }
})

test('single and shared text planes keep the same texture coordinates up to the edge in both views', async (t) => {
    const previous = globalThis.document
    t.after(() => {
        if (previous === undefined) delete globalThis.document
        else globalThis.document = previous
    })
    const context = {
        measureText: () => ({ width: 20 }),
        fillText: () => {}
    }
    globalThis.document = {
        createElement: () => ({ getContext: () => context })
    }
    const label = {
        text: 'R3',
        fontTypeName: 'TrueType',
        x: 20,
        y: 28,
        height: 20,
        hAlign: 'center',
        vAlign: 'center'
    }
    for (const texts of [[label], [label, { ...label, x: -20 }]]) {
        const detail = { silkscreen: { top: { texts } } }
        const full = await render({ widthMil: 120, heightMil: 120 }, detail)
        const clipped = await render({ widthMil: 120, heightMil: 60 }, detail)
        for (const y of [1, -1]) {
            for (const { ink } of [full, clipped]) {
                PcbScene3dViewCompensation.apply(ink, { x: 1, y, z: 1 })
                ink.updateMatrixWorld(true)
            }
            assert.ok(sample(full.ink, 1, 21, 31))
            assert.ok(!sample(clipped.ink, 1, 21, 31))
            for (const row of [24.5, 29.5]) {
                const expected = sample(full.ink, 1, 21, row)
                const actual = sample(clipped.ink, 1, 21, row)
                assert.ok(actual?.uv && expected?.uv)
                assert.ok(actual.uv.distanceTo(expected.uv) < 1e-5)
            }
        }
    }
})

test('ink follows a rounded notch from a drill on the board edge', async () => {
    const face = {
        fills: [{ points: PolygonFixtures.rectangle(-35, 0, 35, 35) }]
    }
    const { ink } = await render(
        { widthMil: 100, heightMil: 60 },
        {
            pads: [{ x: 0, y: 30, holeDiameter: 20 }],
            silkscreen: { top: face, bottom: face }
        }
    )
    for (const sign of [-1, 1]) {
        assert.ok(!sample(ink, sign, 0, 21))
        assert.ok(sample(ink, sign, 0, 19))
        assert.ok(!sample(ink, sign, 6, 24))
        assert.ok(sample(ink, sign, 9, 24))
    }
})
