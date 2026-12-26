import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'

import { PcbScene3dCopperDetailGroupBuilder } from '../src/PcbScene3dCopperDetailGroupBuilder.mjs'
import { PcbScene3dSilkscreenFactory } from '../src/PcbScene3dSilkscreenFactory.mjs'

/**
 * Builds the points of a rectangle.
 * @param {number} left Left side.
 * @param {number} bottom Lower side.
 * @param {number} right Right side.
 * @param {number} top Upper side.
 * @returns {{ x: number, y: number }[]} Points.
 */
function rectangle(left, bottom, right, top) {
    return [
        { x: left, y: bottom },
        { x: right, y: bottom },
        { x: right, y: top },
        { x: left, y: top }
    ]
}

/**
 * Returns the triangles of a group that face up.
 * @param {any} group Group.
 * @returns {number[][][]} Triangles of three points each.
 */
function facesUp(group) {
    const triangles = []
    group.updateMatrixWorld(true)
    group.traverse(({ geometry, matrixWorld }) => {
        if (!geometry) return
        const { index, attributes } = geometry
        const count = index ? index.count : attributes.position.count
        for (let start = 0; start < count; start += 3) {
            const corners = [0, 1, 2].map((step) =>
                new THREE.Vector3()
                    .fromBufferAttribute(
                        attributes.position,
                        index ? index.getX(start + step) : start + step
                    )
                    .applyMatrix4(matrixWorld)
                    .toArray()
            )
            if (Math.abs(doubleArea(corners)) > 1e-9) triangles.push(corners)
        }
    })
    return triangles
}

/**
 * Returns twice the signed area of a triangle seen from the top.
 * @param {number[][]} corners Three points.
 * @returns {number}
 */
function doubleArea([[ax, ay], [bx, by], [cx, cy]]) {
    return (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
}

/**
 * Tells whether triangles cover a point.
 * @param {number[][][]} triangles Triangles.
 * @param {number} x X coordinate.
 * @param {number} y Y coordinate.
 * @returns {boolean}
 */
function covers(triangles, x, y) {
    return triangles.some(([a, b, c]) => {
        const sides = [
            doubleArea([a, b, [x, y]]),
            doubleArea([b, c, [x, y]]),
            doubleArea([c, a, [x, y]])
        ]
        return (
            sides.every((side) => side >= -1e-6) ||
            sides.every((side) => side <= 1e-6)
        )
    })
}

/**
 * Builds the copper of a covered area of 200 by 100 mils below a silkscreen.
 * @param {object[]} fills Areas of the silkscreen.
 * @returns {number[][][]} Triangles.
 */
function copperBelow(fills) {
    return facesUp(
        PcbScene3dCopperDetailGroupBuilder.build(
            THREE,
            {
                sourceFormat: 'gerber',
                board: {
                    widthMil: 400,
                    heightMil: 400,
                    thicknessMil: 62,
                    surfaceColor: 0x17396b
                },
                detail: {
                    silkscreen: { top: { fills } },
                    tracks: [],
                    arcs: [],
                    fills: [],
                    polygons: [
                        {
                            points: rectangle(0, 0, 200, 100),
                            layerId: 1,
                            hasSolderMask: true
                        }
                    ],
                    pads: [],
                    vias: []
                }
            },
            31,
            (x, y) => ({ x, y })
        )
    )
}

/**
 * Builds the silkscreen of the top side.
 * @param {object} artwork Artwork of the side.
 * @returns {number[][][]} Triangles.
 */
function silkscreen(artwork) {
    return facesUp(
        PcbScene3dSilkscreenFactory.buildGroup(
            THREE,
            {
                top: { tracks: [], arcs: [], fills: [], ...artwork },
                bottom: { tracks: [], arcs: [], fills: [] }
            },
            32,
            -32,
            (x, y) => ({ x, y })
        )
    )
}

test('covered copper remains intact below ink and through the holes in it', () => {
    const area = { points: rectangle(50, 20, 150, 80) }
    const whole = copperBelow([area])
    assert.equal(covers(whole, 20, 50), true)
    assert.equal(covers(whole, 100, 50), true)

    const open = copperBelow([{ ...area, holes: [rectangle(80, 40, 120, 60)] }])
    assert.equal(covers(open, 20, 50), true)
    assert.equal(covers(open, 100, 50), true)
    assert.deepEqual(whole, open)
    assert.deepEqual(whole, copperBelow([]))
})

test('pieces of a silkscreen stroke hide no copper, like whole strokes', () => {
    const copper = copperBelow([
        { points: rectangle(50, 47, 150, 53), isStroke: true }
    ])

    assert.equal(covers(copper, 100, 50), true)
})

test('pieces of a silkscreen stroke are as wide as whole strokes', () => {
    const halfWidth = (artwork) => {
        const triangles = silkscreen(artwork)
        let distance = 0
        while (covers(triangles, 100, 50 + distance)) distance += 0.05
        return distance
    }
    const stroke = halfWidth({
        tracks: [{ x1: 0, y1: 50, x2: 200, y2: 50, width: 6 }]
    })
    const points = rectangle(0, 47, 200, 53)

    assert.ok(Math.abs(stroke - 3) < 0.1, stroke)
    assert.ok(
        Math.abs(halfWidth({ fills: [{ points, isStroke: true }] }) - stroke) <
            0.1
    )
    // Other areas reach a little further, which closes gaps between them.
    assert.ok(halfWidth({ fills: [{ points }] }) > stroke + 0.5)
})
