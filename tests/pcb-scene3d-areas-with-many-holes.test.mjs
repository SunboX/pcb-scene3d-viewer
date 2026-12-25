import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import test from 'node:test'
import earcut from 'earcut'
import * as THREE from 'three'

import { PcbAssemblyMeshUtils } from '../src/PcbAssemblyMeshUtils.mjs'
import { PcbScene3dCopperFillMeshBuilder } from '../src/PcbScene3dCopperFillMeshBuilder.mjs'
import { PcbScene3dSilkscreenCopperCutoutBuilder } from '../src/PcbScene3dSilkscreenCopperCutoutBuilder.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const HOLES = 3000
const { outline, drills } = PolygonFixtures.drillGrid(60, 50)
const TRIANGLES = outline.length + drills.flat().length + 2 * HOLES - 2

/**
 * Measures the time of a function.
 * @template T
 * @param {() => T} run Function.
 * @returns {{ result: T, time: number }} Its result, and its time in milliseconds.
 */
function timed(run) {
    const start = performance.now()
    const result = run()
    return { result, time: performance.now() - start }
}

// Walks along all holes that are connected already for every other one.
const slow = timed(() => {
    const starts = drills.map(
        (_, index) => outline.length + drills[0].length * index
    )
    const points = [outline, ...drills].flat()
    return earcut(
        points.flatMap(({ x, y }) => [x, y]),
        starts
    )
}).time

test('Exported areas with thousands of holes are built fast', () => {
    const pairs = (ring) => ring.map(({ x, y }) => [x, y])
    const { result, time } = timed(() =>
        PcbAssemblyMeshUtils.prismWithHoles(
            'area',
            pairs(outline),
            drills.map(pairs),
            0,
            1
        )
    )

    assert.equal(
        result.faces.filter((face) => face.length === 3).length,
        2 * TRIANGLES
    )
    assert.ok(time < slow / 2, `${time.toFixed()} of ${slow.toFixed()} ms`)
})

test('Copper areas with thousands of holes are built fast', () => {
    const { result, time } = timed(() =>
        PcbScene3dCopperFillMeshBuilder.build(
            THREE,
            [{ layerId: 1, points: outline, holes: drills }],
            0,
            0.2,
            (x, y) => ({ x, y }),
            false,
            new THREE.MeshBasicMaterial(),
            [],
            { surfaceOnly: true }
        )
    )

    assert.equal(result.geometry.getAttribute('position').count / 3, TRIANGLES)
    assert.ok(time < slow / 2, `${time.toFixed()} of ${slow.toFixed()} ms`)
})

test('Bare areas with thousands of holes cut the silkscreen fast', () => {
    const { result, time } = timed(() =>
        PcbScene3dSilkscreenCopperCutoutBuilder.build(
            {
                fills: [
                    {
                        layerId: 1,
                        hasSolderMask: false,
                        points: outline,
                        holes: drills
                    }
                ]
            },
            { top: true }
        )
    )

    assert.equal(result.top.length, TRIANGLES)
    assert.ok(time < slow / 2, `${time.toFixed()} of ${slow.toFixed()} ms`)
})
