import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbAssemblyArcOutline } from '../src/PcbAssemblyArcOutline.mjs'
import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'

/**
 * Checks whether a point lies in the areas of an arc.
 * @param {{ outer: number[][], holes: number[][][] }[]} areas Areas.
 * @param {number} x X coordinate.
 * @param {number} y Y coordinate.
 * @returns {boolean}
 */
function covers(areas, x, y) {
    const isInside = (loop) =>
        loop.reduce((inside, [endX, endY], index) => {
            const [startX, startY] = loop.at(index - 1)
            const crosses =
                startY > y !== endY > y &&
                x < ((endX - startX) * (y - startY)) / (endY - startY) + startX
            return crosses ? !inside : inside
        }, false)
    return areas.some(
        ({ outer, holes }) => isInside(outer) && !holes.some(isInside)
    )
}

test('open arcs of exported boards end round in both directions', () => {
    for (const sweepAngle of [90, -270]) {
        const areas = PcbAssemblyArcOutline.resolve({
            x: 0,
            y: 0,
            radius: 100,
            width: 20,
            startAngle: 0,
            sweepAngle
        })
        const back = sweepAngle > 0 ? -1 : 1

        assert.equal(areas.length, 1)
        assert.equal(areas[0].holes.length, 0)
        assert.equal(covers(areas, 100, 9.5 * back), true)
        assert.equal(covers(areas, 100, 10.5 * back), false)
        assert.equal(covers(areas, 109, 6 * back), false)
        assert.equal(covers(areas, 9.5 * back, 100), true)
        assert.equal(covers(areas, 10.5 * back, 100), false)
    }
})

test('round ends that meet close an arc around its middle', () => {
    const areas = PcbAssemblyArcOutline.resolve({
        radius: 100,
        width: 40,
        startAngle: 10,
        sweepAngle: 340
    })

    assert.equal(areas.length, 1)
    assert.equal(areas[0].holes.length, 1)
    assert.equal(covers(areas, 100, 0), true)
    assert.equal(covers(areas, 70, 0), false)
    assert.equal(covers(areas, 0, 0), false)
})

test('arcs that are as wide as their diameter stay one area', () => {
    const areas = PcbAssemblyArcOutline.resolve({
        radius: 10,
        width: 20,
        startAngle: 0,
        sweepAngle: 90
    })

    assert.equal(areas.length, 1)
    assert.equal(covers(areas, 10, -9), true)
    assert.equal(covers(areas, -9, 10), true)
    assert.equal(covers(areas, 13, 13), true)
    assert.equal(covers(areas, -5, -5), false)
})

test('full circles of exported boards have no ends', () => {
    const [{ outer }] = PcbAssemblyArcOutline.resolve({
        radius: 100,
        width: 20,
        startAngle: 30,
        sweepAngle: 360
    })
    const distances = outer.map(([x, y]) => Math.hypot(x, y))

    assert.ok(
        distances.every(
            (distance) =>
                Math.abs(distance - 110) < 1e-9 ||
                Math.abs(distance - 90) < 1e-9
        )
    )
})

test('copper and silkscreen arcs of exported boards reach past their ends', async () => {
    const arc = {
        x: 0,
        y: 0,
        radius: 100,
        width: 20,
        startAngle: 0,
        sweepAngle: 180
    }
    const { meshes } = await PcbAssemblyGeometryBuilder.build({
        board: {
            minX: -200,
            minY: -200,
            widthMil: 400,
            heightMil: 400,
            thicknessMil: 60
        },
        detail: {
            arcs: [
                { ...arc, layerId: 1 },
                { ...arc, layerId: 32 }
            ],
            silkscreen: { top: { arcs: [arc] }, bottom: { arcs: [arc] } }
        }
    })

    for (const name of [
        'copper-top-arc-1',
        'copper-bottom-arc-2',
        'silkscreen-top-arc-1',
        'silkscreen-bottom-arc-1'
    ]) {
        const mesh = meshes.find((candidate) => candidate.name === name)
        const lowest = Math.min(...mesh.vertices.map(([, y]) => y))
        const highest = Math.max(...mesh.vertices.map(([, y]) => y))

        assert.ok(Math.abs(highest - lowest - 120) < 0.01, name)
    }
})
