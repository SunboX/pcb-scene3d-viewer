import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'

import { PcbAssemblyDrilledStrokeOutline } from '../src/PcbAssemblyDrilledStrokeOutline.mjs'
import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbAssemblyMeshUtils } from '../src/PcbAssemblyMeshUtils.mjs'
import { PcbScene3dCopperFactory } from '../src/PcbScene3dCopperFactory.mjs'
import { hasVerticalWallThroughPoint } from './helpers/PcbScene3dCopperTestGeometry.mjs'

/** Pads that a file draws with a round pen of 80 mil: a stroke, a dot, and an arc. */
const TRACK = { layerId: 1, x1: -60, y1: 0, x2: 60, y2: 0, width: 80 }
const DOT = { layerId: 1, x1: 300, y1: 0, x2: 300, y2: 0, width: 80 }
const ARC = {
    layerId: 1,
    x: 0,
    y: 300,
    radius: 100,
    width: 80,
    startAngle: 0,
    sweepAngle: 180
}

/**
 * Builds the outline of a round hole or of a slot as scenes name it.
 * @param {number} x Middle of the hole, or of one end of the slot.
 * @param {number} y Middle of the hole, or of one end of the slot.
 * @param {number} radius Radius of the hole.
 * @param {number} [length] Length from one round end of the slot to the other, along X.
 * @returns {{ x: number, y: number }[]} Closed ring.
 */
function holeAt(x, y, radius, length = 0) {
    const ring = PcbAssemblyMeshUtils.capsulePoints(
        x,
        y,
        x + length,
        y,
        radius,
        24
    ).map(([left, low]) => ({ x: left, y: low }))
    return [...ring, ring[0]]
}

/**
 * Builds a finder for places that areas cover.
 * @param {{ outer: number[][], holes: number[][][] }[]} areas Areas.
 * @returns {(x: number, y: number) => boolean}
 */
function coverageOf(areas) {
    const isInside = (ring, x, y) =>
        ring.reduce((inside, [endX, endY], index) => {
            const [startX, startY] = ring.at(index - 1)
            const crosses =
                startY > y !== endY > y &&
                x < ((endX - startX) * (y - startY)) / (endY - startY) + startX
            return crosses ? !inside : inside
        }, false)
    return (x, y) =>
        areas.some(
            ({ outer, holes }) =>
                isInside(outer, x, y) &&
                !holes.some((hole) => isInside(hole, x, y))
        )
}

/**
 * Builds a finder for places that faces cover.
 * @param {number[][][]} faces Corners of each face.
 * @returns {(x: number, y: number) => boolean}
 */
function coverageOfFaces(faces) {
    return coverageOf(faces.map((outer) => ({ outer, holes: [] })))
}

/**
 * Builds the bare copper of the upper side in the view.
 * @param {object} detail Copper.
 * @returns {{ covers: (x: number, y: number) => boolean, positions: number[] }}
 */
function buildBareCopper(detail) {
    const group = PcbScene3dCopperFactory.buildGroup(
        THREE,
        detail,
        5,
        -5,
        (x, y) => ({ x, y })
    )
    const positions = []
    group.traverse((mesh) => {
        if (!mesh.isMesh) return
        const geometry = mesh.geometry.index
            ? mesh.geometry.toNonIndexed()
            : mesh.geometry
        positions.push(...geometry.getAttribute('position').array)
    })
    const triangles = Array.from(
        { length: positions.length / 9 },
        (_, triangle) =>
            [0, 3, 6].map((corner) =>
                positions.slice(
                    triangle * 9 + corner,
                    triangle * 9 + corner + 2
                )
            )
    )
    return { covers: coverageOfFaces(triangles), positions }
}

/**
 * Builds the copper of an exported board and finds places of the scene in it.
 * @param {object} detail Copper.
 * @returns {Promise<{ names: string[], covers: (x: number, y: number) => boolean }>}
 */
async function buildExportedCopper(detail) {
    const { meshes } = await PcbAssemblyGeometryBuilder.build({
        board: {
            minX: -400,
            minY: -400,
            widthMil: 800,
            heightMil: 1000,
            thicknessMil: 60
        },
        detail
    })
    const copper = meshes.filter(({ name }) => name.startsWith('copper-'))
    const upperFaces = copper.flatMap(({ vertices, faces }) => {
        const top = Math.max(...vertices.map(([, , z]) => z))
        return faces
            .map((face) => face.map((index) => vertices[index]))
            .filter((corners) => corners.every(([, , z]) => z === top))
    })
    const covers = coverageOfFaces(upperFaces)
    return {
        names: copper.map(({ name }) => name),
        // Exported boards count Y upwards, scenes count it downwards.
        covers: (x, y) => covers(x, -y)
    }
}

test('A stroke is open where it names holes', () => {
    const covers = coverageOf(
        PcbAssemblyDrilledStrokeOutline.track({
            ...TRACK,
            holes: [holeAt(0, 0, 20), holeAt(60, 0, 15), holeAt(-60, 40, 10)]
        })
    )

    // In the middle, at one end, and across the edge.
    assert.equal(covers(0, 0), false)
    assert.equal(covers(60, 0), false)
    assert.equal(covers(-60, 35), false)
    assert.equal(covers(0, 25), true)
    assert.equal(covers(80, 0), true)
    assert.equal(covers(-60, 25), true)
    assert.equal(covers(0, 45), false)
})

test('Holes of a stroke may overlap each other', () => {
    const areas = PcbAssemblyDrilledStrokeOutline.track({
        ...TRACK,
        holes: [holeAt(-10, 0, 20), holeAt(10, 0, 20)]
    })
    const covers = coverageOf(areas)

    assert.equal(areas.length, 1)
    assert.equal(areas[0].holes.length, 1)
    for (const x of [-25, 0, 25]) assert.equal(covers(x, 0), false)
    assert.equal(covers(35, 0), true)
})

test('Dots and arcs are open where they name holes', () => {
    const dot = coverageOf(
        PcbAssemblyDrilledStrokeOutline.track({
            ...DOT,
            holes: [holeAt(300, 0, 20)]
        })
    )
    const arc = coverageOf(
        PcbAssemblyDrilledStrokeOutline.arc({
            ...ARC,
            holes: [holeAt(0, 400, 20), holeAt(100, 300, 15)]
        })
    )

    assert.equal(dot(300, 0), false)
    assert.equal(dot(330, 0), true)
    assert.equal(arc(0, 400), false)
    assert.equal(arc(100, 300), false)
    assert.equal(arc(0, 430), true)
    assert.equal(arc(-100, 300), true)
})

test('Bare strokes have an open hole with a wall in the view', () => {
    const slot = holeAt(-30, 0, 20, 60)
    const { covers, positions } = buildBareCopper({
        tracks: [
            { ...TRACK, holes: [slot] },
            { ...DOT, holes: [holeAt(300, 0, 20)] }
        ],
        arcs: [{ ...ARC, holes: [holeAt(0, 400, 20)] }]
    })

    for (const x of [-45, 0, 45]) assert.equal(covers(x, 0), false)
    assert.equal(covers(300, 0), false)
    assert.equal(covers(0, 400), false)
    assert.equal(covers(0, 30), true)
    assert.equal(covers(90, 0), true)
    assert.equal(covers(330, 0), true)
    assert.equal(covers(0, 430), true)
    for (const { x, y } of slot) {
        assert.ok(hasVerticalWallThroughPoint(positions, x, y))
    }
})

test('Exported strokes have open holes', async () => {
    const { names, covers } = await buildExportedCopper({
        tracks: [
            { ...TRACK, holes: [holeAt(-30, 0, 20, 60)] },
            { ...DOT, holes: [holeAt(300, 0, 20)] },
            // A slot across a narrow stroke leaves one part on each side.
            {
                ...TRACK,
                y1: 180,
                y2: 180,
                width: 10,
                holes: [holeAt(-20, 180, 15, 40)]
            }
        ],
        arcs: [{ ...ARC, holes: [holeAt(0, 400, 20)] }]
    })

    assert.deepEqual(names, [
        'copper-top-track-1',
        'copper-top-track-2',
        'copper-top-track-3-island-1',
        'copper-top-track-3-island-2',
        'copper-top-arc-1'
    ])
    for (const x of [-45, 0, 45]) assert.equal(covers(x, 0), false)
    assert.equal(covers(300, 0), false)
    assert.equal(covers(0, 180), false)
    assert.equal(covers(0, 400), false)
    assert.equal(covers(0, 30), true)
    assert.equal(covers(330, 0), true)
    assert.equal(covers(-50, 180), true)
    assert.equal(covers(50, 180), true)
    assert.equal(covers(0, 430), true)
})
