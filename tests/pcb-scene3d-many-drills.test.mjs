import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dBoardShapeFactory } from '../src/PcbScene3dBoardShapeFactory.mjs'
import { PcbScene3dPadFactory } from '../src/PcbScene3dPadFactory.mjs'
import { PcbScene3dRuntimeBoardMeshes } from '../src/PcbScene3dRuntimeBoardMeshes.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const LIFT_MIL = 0.04

/**
 * Keeps a board point where it is.
 * @param {number} x X coordinate.
 * @param {number} y Y coordinate.
 * @returns {{ x: number, y: number }}
 */
function samePoint(x, y) {
    return { x, y }
}

/**
 * Describes a board without a drawn outline. Its center is the origin.
 * @param {number} widthMil Width.
 * @param {number} heightMil Height.
 * @returns {object}
 */
function createBoard(widthMil, heightMil) {
    return { widthMil, heightMil, thicknessMil: 62, segments: [] }
}

/**
 * Places vias in even rows and columns around the origin.
 * @param {number} columns Number of columns.
 * @param {number} rows Number of rows.
 * @param {number} pitch Distance between neighbors.
 * @returns {object[]}
 */
function createVias(columns, rows, pitch) {
    return Array.from({ length: columns * rows }, (_, index) => ({
        x: pitch * ((index % columns) - (columns - 1) / 2),
        y: pitch * (Math.floor(index / columns) - (rows - 1) / 2),
        diameter: 24,
        holeDiameter: 12
    }))
}

/**
 * Lists the points of a shape's outline.
 * @param {any} shape Shape.
 * @returns {number[][]}
 */
function outlinePoints(shape) {
    return shape.getPoints(12).map(({ x, y }) => [x, y])
}

test('drills on the edge of a board notch its outline and all others become holes', () => {
    const board = createBoard(1000, 600)
    const vias = [
        ...createVias(8, 5, 100),
        { x: 500, y: 40, holeDiameter: 60 },
        { x: -480, y: -290, holeDiameter: 50 },
        { x: 900, y: 0, holeDiameter: 30 }
    ]
    const pads = [
        { x: 440, y: 240, holeDiameter: 20, holeShape: 2, holeSlotLength: 70 }
    ]
    const shape = PcbScene3dBoardShapeFactory.buildShape(
        THREE,
        board,
        { vias, pads },
        samePoint
    )
    const isNotched = (x, y, radius) =>
        outlinePoints(shape).some(
            (point) =>
                Math.abs(Math.hypot(point[0] - x, point[1] - y) - radius) < 0.01
        )

    assert.equal(shape.holes.length, 41)
    assert.ok(isNotched(500, 40, 30))
    assert.ok(isNotched(-480, -290, 25))
    assert.deepEqual(
        PcbScene3dBoardShapeFactory.resolveCircularEdgeDrills(
            THREE,
            board,
            { vias, pads },
            samePoint
        ).map(({ x, y, diameter }) => [x, y, diameter]),
        [
            [500, 40, 60],
            [-480, -290, 50],
            [900, 0, 30]
        ]
    )
})

test('the outline of a board comes without looking for its inner holes', () => {
    const board = {
        ...createBoard(1000, 600),
        cutouts: [
            {
                points: PolygonFixtures.rectangle(-420, -30, -380, 30)
            }
        ]
    }
    for (const edgeVias of [[], [{ x: 500, y: 40, holeDiameter: 60 }]]) {
        const detail = { vias: [...createVias(8, 5, 90), ...edgeVias] }
        const outline = PcbScene3dBoardShapeFactory.buildOutlineShape(
            THREE,
            board,
            detail,
            samePoint
        )
        const shape = PcbScene3dBoardShapeFactory.buildShape(
            THREE,
            board,
            detail,
            samePoint
        )
        assert.deepEqual(outlinePoints(outline), outlinePoints(shape))
        assert.equal(outline.holes.length, 0)
        assert.ok(shape.holes.length >= 40)
    }
})

test('boards with thousands of drills are built quickly', () => {
    const sceneDescription = {
        board: createBoard(6200, 3200),
        detail: { vias: createVias(100, 50, 60), pads: [] }
    }
    const start = performance.now()
    const board = PcbScene3dRuntimeBoardMeshes.buildBoardMesh(
        THREE,
        sceneDescription,
        samePoint
    )
    const elapsed = performance.now() - start
    const meshes = []
    board.traverse((node) => {
        if (node.isMesh) meshes.push(node)
    })
    assert.ok(
        meshes.every(({ geometry }) => geometry.attributes.position.count > 5e4)
    )
    assert.ok(elapsed < 8000, 'took ' + Math.round(elapsed) + ' ms')
})

test('pads are cut by drills of any pad that reaches into them', () => {
    const neighbors = Array.from({ length: 60 }, (_, index) => ({
        x: 1000 + 40 * index,
        y: 0,
        sizeTopX: 20,
        sizeTopY: 20,
        shapeTop: 1,
        holeDiameter: 8
    }))
    // A long slot whose own middle lies far away from the pad.
    const slot = {
        x: 300,
        y: 0,
        sizeTopX: 20,
        sizeTopY: 20,
        shapeTop: 1,
        holeDiameter: 20,
        holeShape: 2,
        holeSlotLength: 560
    }
    const pad = { x: 0, y: 0, sizeTopX: 80, sizeTopY: 80, shapeTop: 2 }
    const farPad = { ...pad, y: 200 }
    const group = PcbScene3dPadFactory.buildGroup(
        THREE,
        [pad, farPad, slot, ...neighbors],
        14.2,
        samePoint
    )
    const covers = (index, x, y) => {
        group.updateMatrixWorld(true)
        const root = group.children[index]
        const raycaster = new THREE.Raycaster(
            new THREE.Vector3(root.position.x + x, root.position.y + y, 100),
            new THREE.Vector3(0, 0, -1)
        )
        return raycaster.intersectObject(root, true).length > 0
    }
    assert.equal(covers(0, 30, 0), false)
    assert.equal(covers(0, 30, 20), true)
    assert.equal(covers(0, -10, 0), true)
    assert.equal(covers(1, 30, 0), true)
})

test('pads lie above earlier pads that they touch and nowhere else', () => {
    const pad = (x, y, width, height, more = {}) => ({
        x,
        y,
        sizeTopX: width,
        sizeTopY: height,
        shapeTop: 2,
        ...more
    })
    const drilled = { shapeTop: 1, holeDiameter: 10 }
    const pads = [
        pad(0, 0, 40, 40),
        pad(30, 0, 40, 40),
        // Touches the second pad and the first one of the next cell.
        pad(60, 0, 40, 40),
        pad(500, 500, 40, 40),
        // Reaches over far more cells than a pad is noted in.
        pad(3000, 3000, 3200, 3200),
        pad(2500, 2500, 40, 40),
        pad(2500, 2500, 20, 20, drilled),
        // Contacts never rise above drilled pads.
        pad(2500, 2500, 10, 10),
        // Even a drilled pad on its own is one level higher.
        pad(9000, 0, 40, 40, drilled),
        pad(-900, -900, 40, 40)
    ]
    const group = PcbScene3dPadFactory.buildGroup(THREE, pads, 14.2, samePoint)
    const levels = group.children.map((root) =>
        Math.round((root.children[0].position.z - 14.2) / LIFT_MIL)
    )
    assert.deepEqual(levels, [0, 1, 2, 0, 0, 1, 2, 2, 1, 0])
})

test('thousands of drilled pads are built quickly', () => {
    const pads = createVias(80, 50, 60).map(({ x, y }) => ({
        x,
        y,
        sizeTopX: 40,
        sizeTopY: 40,
        shapeTop: 1,
        holeDiameter: 20
    }))
    const start = performance.now()
    const group = PcbScene3dPadFactory.buildGroup(THREE, pads, 14.2, samePoint)
    const elapsed = performance.now() - start
    assert.equal(group.children.length, 4000)
    assert.ok(elapsed < 8000, 'took ' + Math.round(elapsed) + ' ms')
})
