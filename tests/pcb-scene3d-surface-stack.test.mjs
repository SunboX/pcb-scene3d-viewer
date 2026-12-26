import { PcbScene3dSilkscreenCopperCutoutBuilder } from '../src/PcbScene3dSilkscreenCopperCutoutBuilder.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dGeneratedGeometryBuilder } from '../src/PcbScene3dGeneratedGeometryBuilder.mjs'
import { PcbScene3dInkSupport } from '../src/PcbScene3dInkSupport.mjs'
import { PcbScene3dRuntimeSurfaceArtworkLoader } from '../src/PcbScene3dRuntimeSurfaceArtworkLoader.mjs'
import { PcbScene3dSurfaceStack as Stack } from '../src/PcbScene3dSurfaceStack.mjs'

/** One strip crossing exposed laminate, mask, two pad types and a narrow trace. */
async function printedBoard(sign, vias = []) {
    const bottom = sign < 0
    const layerId = bottom ? 32 : 1
    const pad = {
        layerId,
        y: 0,
        sizeTopX: 58,
        sizeTopY: 28,
        sizeBottomX: 58,
        sizeBottomY: 28,
        shapeTop: 2,
        shapeBottom: 2,
        hasTopSolderMaskOpening: !bottom,
        hasBottomSolderMaskOpening: bottom
    }
    const artwork = { tracks: [{ x1: -260, x2: 260, y1: 0, y2: 0, width: 7 }] }
    const board = {
        thicknessMil: 62,
        heightMil: 200,
        widthMil: 580,
        segments: []
    }
    const sceneDescription = {
        board,
        sourceFormat: 'altium',
        detail: {
            pads: [
                { ...pad, x: -210, isSolderMaskOnly: true },
                { ...pad, x: -70 },
                { ...pad, x: 85 },
                {
                    ...pad,
                    x: 0,
                    hasTopSolderMaskOpening: false,
                    hasBottomSolderMaskOpening: false
                }
            ],
            vias,
            tracks: [
                { layerId, x1: 148.3, x2: 148.3, y1: -30, y2: 30, width: 0.6 }
            ],
            // Normalized artwork already includes the physical drill cutouts.
            silkscreen: PcbScene3dSilkscreenCopperCutoutBuilder.apply(
                { top: artwork, bottom: artwork },
                { vias }
            ),
            paste: {
                [bottom ? 'bottom' : 'top']: {
                    tracks: [{ x1: 210, x2: 232, y1: 0, y2: 0, width: 12 }]
                }
            }
        }
    }
    const groups = new Map([
        ['silkscreen', new THREE.Group()],
        ['paste', new THREE.Group()],
        [
            'board',
            PcbScene3dGeneratedGeometryBuilder.build(
                THREE,
                'board',
                sceneDescription
            )
        ]
    ])
    await PcbScene3dRuntimeSurfaceArtworkLoader.loadAll({
        three: THREE,
        groups,
        sceneDescription,
        normalizePoint: (x, y) => ({ x, y }),
        shouldContinue: () => true
    })
    const copper = PcbScene3dGeneratedGeometryBuilder.build(
        THREE,
        'copper',
        sceneDescription
    )
    await PcbScene3dInkSupport.fit(THREE, groups, copper, board)
    for (const group of [...groups.values(), copper])
        group.updateMatrixWorld(true)
    return {
        ink: groups.get('silkscreen'),
        mask: groups.get('board'),
        paste: groups.get('paste'),
        copper
    }
}

/** Measure the actual outermost triangle on one face. */
function height(group, sign, x, y = 0) {
    const ray = new THREE.Raycaster(
        new THREE.Vector3(x, y, 100 * sign),
        new THREE.Vector3(0, 0, -sign),
        0,
        100
    )
    const hit = ray.intersectObject(group)[0]
    return hit && hit.point.z * sign - 31
}

for (const sign of [-1, 1]) {
    const face = sign === 1 ? 'top' : 'bottom'
    test(
        'the printed stroke follows the local substrate and copper steps on the ' +
            face,
        async () => {
            const { mask, ink, copper, paste } = await printedBoard(sign)
            const levels = [
                [mask, -210, 0],
                [mask, -140, Stack.mask],
                [copper, -70, Stack.copper],
                [copper, 0, Stack.covered],
                [copper, 85, Stack.copper],
                [copper, 148.3, Stack.track],
                [paste, 220, Stack.paste + 0.04]
            ]
            for (const [layer, x, expected] of levels) {
                const base = height(layer, sign, x)
                const center = height(ink, sign, x)
                const rim = height(ink, sign, x, 3.2)
                assert.ok(
                    Math.abs(base - expected) < 0.001,
                    'support at ' + x + ' was ' + base
                )
                assert.ok(
                    center > base + 0.7 && center < base + 1.05,
                    'print at ' + x + ' was ' + center
                )
                assert.ok(
                    rim > base && rim < center,
                    'edge at ' + x + ' was ' + rim
                )
                assert.ok(
                    height(ink, -sign, x) < Stack.mask + 1.05,
                    'opposite face at ' + x
                )
            }
            assert.equal(height(copper, sign, -210), undefined)
            // The narrow track crosses between samples. No ink triangle may
            // dip into it, even at the edges of the printed line.
            for (const x of [148.01, 148.3, 148.59]) {
                for (let y = -3.2; y <= 3.2; y += 0.1)
                    assert.ok(height(ink, sign, x, y) > Stack.track)
            }
            assert.ok(height(ink, sign, 180) < Stack.mask + 1.05)
        }
    )
}

test('ink crosses the raised lip but leaves the via bore open on both sides', async () => {
    const { ink, copper } = await printedBoard(1, [
        {
            x: -140,
            y: 0,
            diameter: 26,
            holeDiameter: 10,
            isTentingTop: true,
            isTentingBottom: true
        }
    ])
    for (const sign of [-1, 1]) {
        assert.equal(height(ink, sign, -140), undefined)
        for (const x of [-146.2, -133.8]) {
            const via = height(copper, sign, x)
            assert.ok(via > Stack.track + 0.2)
            assert.ok(height(ink, sign, x) > via)
        }
    }
})
