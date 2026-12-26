import assert from 'node:assert/strict'
import test from 'node:test'

import * as THREE from 'three'

import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dCopperDetailFilter } from '../src/PcbScene3dCopperDetailFilter.mjs'
import { PcbScene3dCopperDetailGroupBuilder } from '../src/PcbScene3dCopperDetailGroupBuilder.mjs'
import { PcbScene3dDrillPathFactory } from '../src/PcbScene3dDrillPathFactory.mjs'
import { PcbScene3dPadFactory } from '../src/PcbScene3dPadFactory.mjs'
import { PcbScene3dPadOutline } from '../src/PcbScene3dPadOutline.mjs'
import { PcbScene3dPlatedDrillSpecResolver } from '../src/PcbScene3dPlatedDrillSpecResolver.mjs'

const MIL = 0.0254

/** An angle of copper with an area of 7 square millimeters. */
const ANGLE = [
    [0, 0],
    [4, 0],
    [4, 1],
    [1, 1],
    [1, 4],
    [0, 4]
]

/** A frame of 12 square millimeters whose free middle hangs on a slit. */
const FRAME = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
    [0, 0],
    [1, 1],
    [1, 3],
    [3, 3],
    [3, 1],
    [1, 1]
]

/** Two squares of 1 square millimeter each on a bridge without width. */
const ISLANDS = [
    [0, 0],
    [1, 0],
    [1, 1],
    [3, 1],
    [4, 1],
    [4, 2],
    [3, 2],
    [3, 1],
    [1, 1],
    [0, 1]
]

/**
 * Builds the scene of an invented board.
 * @param {object[]} rows Board rows.
 * @returns {object}
 */
function buildScene(rows) {
    return PcbScene3dCircuitJsonAdapter.build([
        {
            type: 'pcb_board',
            pcb_board_id: 'board',
            center: { x: 0, y: 0 },
            width: 40,
            height: 30,
            thickness: 1.6
        },
        ...rows
    ])
}

/**
 * States loop points as CircuitJSON points.
 * @param {number[][]} loop Loop points in millimeters.
 * @returns {{ x: number, y: number }[]}
 */
function points(loop) {
    return loop.map(([x, y]) => ({ x, y }))
}

/**
 * Describes one pad with an outline of its own.
 * @param {number[][]} loop Outline.
 * @param {object} [fields] Further fields.
 * @returns {object}
 */
function outlinePad(loop, fields = {}) {
    return {
        type: 'pcb_smtpad',
        pcb_smtpad_id: 'own',
        shape: 'polygon',
        layer: 'top',
        x: loop[0][0],
        y: loop[0][1],
        points: points(loop),
        ...fields
    }
}

/**
 * Describes one drilled pad with an outline of its own.
 * @param {number[][]} loop Outline.
 * @param {object} fields Further fields.
 * @returns {object}
 */
function drilledPad(loop, fields) {
    return {
        type: 'pcb_plated_hole',
        pcb_plated_hole_id: 'own',
        shape: 'hole_with_polygon_pad',
        hole_shape: 'circle',
        x: loop[0][0],
        y: loop[0][1],
        pad_outline: points(loop),
        layers: ['top', 'bottom'],
        ...fields
    }
}

/**
 * Lists the triangles that show copper on one face of the 3D view.
 * @param {object} scene Scene description.
 * @param {'top' | 'bottom'} side Board face.
 * @returns {number[][][]} Triangles in board millimeters.
 */
function viewTriangles(scene, side) {
    const mirrorY = side === 'bottom'
    const group = PcbScene3dPadFactory.buildGroup(
        THREE,
        scene.detail.pads,
        0,
        (x, y) => ({ x, y }),
        { side, mirrorY }
    )
    if (mirrorY) group.rotation.x = Math.PI
    group.updateMatrixWorld(true)

    const triangles = []
    group.traverse((mesh) => {
        if (!mesh.isMesh) return
        const geometry = mesh.geometry.index
            ? mesh.geometry.toNonIndexed()
            : mesh.geometry
        const positions = geometry.getAttribute('position')
        for (let index = 0; index < positions.count; index += 3) {
            const corners = [0, 1, 2].map((offset) =>
                new THREE.Vector3()
                    .fromBufferAttribute(positions, index + offset)
                    .applyMatrix4(mesh.matrixWorld)
            )
            const heights = corners.map((corner) => corner.z)
            if (Math.max(...heights) - Math.min(...heights) > 1e-6) continue
            if (heights[0] < 0) continue
            triangles.push(
                corners.map((corner) => [corner.x * MIL, corner.y * MIL])
            )
        }
    })
    return triangles
}

/**
 * Lists the triangles on the upper side of exported pad bodies.
 * @param {object[]} meshes Exported meshes.
 * @returns {number[][][]} Triangles in millimeters.
 */
function exportTriangles(meshes) {
    return meshes.flatMap((mesh) => {
        const top = Math.max(...mesh.vertices.map((vertex) => vertex[2]))
        return mesh.faces
            .map((face) => face.map((index) => mesh.vertices[index]))
            .filter((face) =>
                face.every((vertex) => Math.abs(vertex[2] - top) < 1e-6)
            )
            .map((face) => face.map(([x, y]) => [x * MIL, y * MIL]))
    })
}

/**
 * Exports the pads of one board face.
 * @param {object} scene Scene description.
 * @param {'top' | 'bottom'} side Board face.
 * @returns {Promise<object[]>}
 */
async function exportedPads(scene, side) {
    const { meshes } = await PcbAssemblyGeometryBuilder.build(scene)
    return meshes.filter((mesh) => mesh.name.startsWith('pad-' + side))
}

/**
 * Adds up the area of polygons.
 * @param {number[][][]} polygons Polygons.
 * @returns {number}
 */
function area(polygons) {
    return polygons.reduce((sum, polygon) => {
        const doubleArea = polygon.reduce((total, [x, y], index) => {
            const [nextX, nextY] = polygon[(index + 1) % polygon.length]
            return total + x * nextY - nextX * y
        }, 0)
        return sum + Math.abs(doubleArea) / 2
    }, 0)
}

/**
 * Returns true when one of the polygons covers a point.
 * @param {number[][][]} polygons Polygons.
 * @param {number} x Point X.
 * @param {number} y Point Y.
 * @returns {boolean}
 */
function covers(polygons, x, y) {
    return polygons.some((polygon) =>
        polygon.reduce((inside, [startX, startY], index) => {
            const [endX, endY] = polygon[(index + 1) % polygon.length]
            const crosses =
                startY > y !== endY > y &&
                x < ((endX - startX) * (y - startY)) / (endY - startY) + startX
            return crosses ? !inside : inside
        }, false)
    )
}

/**
 * Turns a loop around the origin.
 * @param {number[][]} loop Loop points.
 * @param {number} angleDeg Counter-clockwise angle.
 * @returns {number[][]}
 */
function turned(loop, angleDeg) {
    const angle = (angleDeg * Math.PI) / 180
    return loop.map(([x, y]) => [
        x * Math.cos(angle) - y * Math.sin(angle),
        x * Math.sin(angle) + y * Math.cos(angle)
    ])
}

/**
 * Asserts two numbers are nearly equal.
 * @param {number} actual Actual value.
 * @param {number} expected Expected value.
 * @param {number} [tolerance] Largest difference.
 * @returns {void}
 */
function assertNear(actual, expected, tolerance = 0.001) {
    assert.ok(
        Math.abs(actual - expected) <= tolerance,
        actual + ' is not ' + expected
    )
}

/**
 * States cutouts as polygons in millimeters.
 * @param {{ x: number, y: number }[][]} cutouts Cutouts in mils.
 * @returns {number[][][]}
 */
function cutoutPolygons(cutouts) {
    return cutouts.map((cutout) =>
        cutout.map((point) => [point.x * MIL, point.y * MIL])
    )
}

test('pads with an outline of their own show it on both faces', () => {
    for (const layer of ['top', 'bottom']) {
        const scene = buildScene([outlinePad(ANGLE, { layer })])
        const other = layer === 'top' ? 'bottom' : 'top'
        const copper = viewTriangles(scene, layer)

        assertNear(area(copper), 7)
        assert.equal(covers(copper, 3.5, 0.5), true)
        assert.equal(covers(copper, 0.5, 3.5), true)
        assert.equal(covers(copper, 3, 3), false)
        assert.equal(viewTriangles(scene, other).length, 0)
    }
})

test('outlines keep their place when the pad states a turn', () => {
    const loop = turned(ANGLE, 30)
    for (const layer of ['top', 'bottom']) {
        const copper = viewTriangles(
            buildScene([outlinePad(loop, { layer, ccw_rotation: 30 })]),
            layer
        )
        const [[near], [far], [free]] = [
            [3.5, 0.5],
            [0.5, 3.5],
            [3, 3]
        ].map((point) => turned([point], 30))

        assertNear(area(copper), 7)
        assert.equal(covers(copper, ...near), true)
        assert.equal(covers(copper, ...far), true)
        assert.equal(covers(copper, ...free), false)
    }
})

test('exported pads follow their outline', async () => {
    for (const side of ['top', 'bottom']) {
        const scene = buildScene([outlinePad(ANGLE, { layer: side })])
        const meshes = await exportedPads(scene, side)
        const copper = exportTriangles(meshes)

        assert.equal(meshes.length, 1)
        assertNear(area(copper), 7)
        assert.equal(covers(copper, 0.5, 3.5), true)
        assert.equal(covers(copper, 3, 3), false)
    }
})

test('free areas inside a pad stay free', async () => {
    const scene = buildScene([outlinePad(FRAME)])

    for (const copper of [
        viewTriangles(scene, 'top'),
        exportTriangles(await exportedPads(scene, 'top'))
    ]) {
        assertNear(area(copper), 12)
        assert.equal(covers(copper, 0.5, 2), true)
        assert.equal(covers(copper, 2, 2), false)
    }
})

test('separate islands of one pad become separate bodies', async () => {
    const scene = buildScene([outlinePad(ISLANDS)])
    const meshes = await exportedPads(scene, 'top')

    assert.deepEqual(
        meshes.map((mesh) => mesh.name),
        ['pad-top-1-island-1', 'pad-top-1-island-2']
    )
    assertNear(area(exportTriangles(meshes)), 2)
    assertNear(area(viewTriangles(scene, 'top')), 2)
})

test('outlines without a stated pad position lie where their points are', () => {
    const scene = buildScene([
        outlinePad(ANGLE, { x: undefined, y: undefined })
    ])

    assert.equal(covers(viewTriangles(scene, 'top'), 3.5, 0.5), true)
})

test('outlines that are plain rectangles stay plain pads', () => {
    const [pad] = buildScene([
        outlinePad([
            [1, 1],
            [4, 1],
            [4, 3],
            [1, 3]
        ])
    ]).detail.pads

    assert.equal(PcbScene3dPadFactory.resolvePadSurfaceSpec(pad).kind, 'rect')
    assertNear(pad.x * MIL, 2.5)
    assertNear(pad.y * MIL, 2)
    assertNear(pad.sizeTopX * MIL, 3)
    assertNear(pad.sizeTopY * MIL, 2)
})

test('drills beside the middle of an outline lie at their stated place', async () => {
    const scene = buildScene([
        drilledPad(ANGLE, {
            hole_diameter: 0.6,
            hole_offset_x: 0.5,
            hole_offset_y: 0.5
        })
    ])
    const drills = [
        ...PcbScene3dDrillPathFactory.resolveBoardDrillSpecs(scene.detail),
        ...PcbScene3dPlatedDrillSpecResolver.resolve(scene.detail),
        ...PcbScene3dCopperDetailFilter.resolve(scene).vias
    ]

    assert.equal(drills.length >= 2, true)
    for (const drill of drills) {
        assertNear(drill.x * MIL, 0.5)
        assertNear(drill.y * MIL, 0.5)
    }
    for (const side of ['top', 'bottom']) {
        for (const copper of [
            viewTriangles(scene, side),
            exportTriangles(await exportedPads(scene, side))
        ]) {
            assertNear(area(copper), 7 - Math.PI * 0.09, 0.01)
            assert.equal(covers(copper, 0.5, 0.5), false)
            assert.equal(covers(copper, 0.9, 0.5), true)
        }
    }
})

test('drills beside the middle of a plain pad lie at their stated place', () => {
    const scene = buildScene([
        {
            type: 'pcb_plated_hole',
            pcb_plated_hole_id: 'plain',
            shape: 'circular_hole_with_rect_pad',
            pad_shape: 'rect',
            hole_shape: 'circle',
            x: 5,
            y: 5,
            rect_pad_width: 4,
            rect_pad_height: 2,
            hole_diameter: 0.8,
            hole_offset_x: 1,
            hole_offset_y: -0.25,
            layers: ['top', 'bottom']
        }
    ])
    const [drill] = PcbScene3dDrillPathFactory.resolveBoardDrillSpecs(
        scene.detail
    )
    const copper = viewTriangles(scene, 'bottom')

    assertNear(drill.x * MIL, 6)
    assertNear(drill.y * MIL, 4.75)
    assert.equal(covers(copper, 6, 4.75), false)
    assert.equal(covers(copper, 5, 5), true)
})

test('slots that state only width and height keep their width', () => {
    const [drill] = PcbScene3dDrillPathFactory.resolveBoardDrillSpecs(
        buildScene([
            {
                type: 'pcb_plated_hole',
                pcb_plated_hole_id: 'slot',
                shape: 'pill_hole_with_rect_pad',
                pad_shape: 'rect',
                hole_shape: 'pill',
                x: 0,
                y: 0,
                rect_pad_width: 4,
                rect_pad_height: 3,
                hole_width: 2,
                hole_height: 0.6,
                layers: ['top', 'bottom']
            }
        ]).detail
    )

    assertNear(drill.diameter * MIL, 0.6)
    assertNear(drill.slotLength * MIL, 2)
})

test('silkscreen is kept off the copper of an outline only', () => {
    const { silkscreen } = buildScene([
        outlinePad(FRAME),
        {
            type: 'pcb_silkscreen_path',
            pcb_silkscreen_path_id: 'line',
            layer: 'top',
            stroke_width: 0.2,
            route: points([
                [-2, 2],
                [6, 2]
            ])
        }
    ]).detail
    const cutouts = cutoutPolygons(silkscreen.top.copperCutouts)

    assertNear(area(cutouts), 12)
    assert.equal(covers(cutouts, 0.5, 2), true)
    assert.equal(covers(cutouts, 2, 2), false)
})

test('the raised mask meets the full edge of a concave land and stays in the notch', () => {
    const scene = buildScene([
        outlinePad(ANGLE),
        {
            type: 'pcb_trace',
            pcb_trace_id: 'trace',
            route: [
                { route_type: 'wire', x: 3, y: -2, width: 0.3, layer: 'top' },
                { route_type: 'wire', x: 3, y: 6, width: 0.3, layer: 'top' }
            ]
        }
    ])
    const group = PcbScene3dCopperDetailGroupBuilder.build(
        THREE,
        scene,
        40,
        (x, y) => ({ x, y })
    )
    group.updateMatrixWorld(true)
    const copper = []
    group.traverse((mesh) => {
        if (mesh.name !== 'mask-covered-copper-tracks') return
        const geometry = mesh.geometry.index
            ? mesh.geometry.toNonIndexed()
            : mesh.geometry
        const positions = geometry.getAttribute('position')
        for (let index = 0; index < positions.count; index += 3) {
            copper.push(
                [0, 1, 2].map((offset) => {
                    const corner = new THREE.Vector3()
                        .fromBufferAttribute(positions, index + offset)
                        .applyMatrix4(mesh.matrixWorld)
                    return [corner.x * MIL, corner.y * MIL]
                })
            )
        }
    })

    assert.equal(covers(copper, 3, -0.01), true)
    assert.equal(covers(copper, 3, 0.01), false)
    assert.equal(covers(copper, 3, 0.99), false)
    assert.equal(covers(copper, 3, 1.01), true)
    assert.equal(covers(copper, 3, 3), true)
    assert.equal(covers(copper, 3, 5), true)
})

test('insetting a concave land preserves the area of its arms', () => {
    const scene = buildScene([outlinePad(ANGLE)])
    const inner = PcbScene3dPadOutline.inset(
        PcbScene3dPadOutline.regions(scene.detail.pads[0]),
        1
    )

    // One mil on every edge of the angle, whose edges are 16 mm long. It has
    // four more outer corners than inner ones.
    assertNear(
        area(inner.flat()) * MIL * MIL,
        7 - 16 * MIL + 4 * MIL * MIL,
        0.0001
    )
})

/** Place of an invented pad far away from the origin of its board. */
const FAR = { x: 12, y: -7 }

/**
 * Asserts that both faces show the turned angle around its drill, in the 3D
 * view and in the exported board.
 * @param {object[]} rows Board rows.
 * @param {number} angleDeg Turn from `x` towards `y` as the rows count.
 * @param {(point: number[]) => number[]} [place] Brings a board point into the export.
 * @returns {Promise<void>}
 */
async function assertAngleAtPad(rows, angleDeg, place = (point) => point) {
    const scene = buildScene(rows)
    const onBoard = (x, y) => {
        const [[turnedX, turnedY]] = turned([[x, y]], angleDeg)
        return [FAR.x + turnedX, FAR.y + turnedY]
    }
    for (const side of ['top', 'bottom']) {
        for (const [copper, map] of [
            [viewTriangles(scene, side), (point) => point],
            [exportTriangles(await exportedPads(scene, side)), place]
        ]) {
            assertNear(area(copper), 7 - Math.PI * 0.09, 0.01)
            assert.equal(covers(copper, ...map(onBoard(3.5, 0.5))), true)
            assert.equal(covers(copper, ...map(onBoard(0.5, 3.5))), true)
            assert.equal(covers(copper, ...map(onBoard(3, 3))), false)
            assert.equal(covers(copper, ...map(onBoard(0.5, 0.5))), false)
        }
    }
    const [drill] = PcbScene3dDrillPathFactory.resolveBoardDrillSpecs(
        scene.detail
    )
    const [drillX, drillY] = onBoard(0.5, 0.5)
    assertNear(drill.x * MIL, drillX)
    assertNear(drill.y * MIL, drillY)
}

test('outlines of drilled pads count from their pad and turn with it', async () => {
    for (const rotation of [0, 30, 90]) {
        await assertAngleAtPad(
            [
                drilledPad(ANGLE, {
                    ...FAR,
                    hole_diameter: 0.6,
                    hole_offset_x: 0.5,
                    hole_offset_y: 0.5,
                    ccw_rotation: rotation
                })
            ],
            rotation
        )
    }
})

test('drilled pads of KiCad boards stay in place, however their outline counts', async () => {
    const source = {
        type: 'source_project_metadata',
        software_used_string: 'kicad'
    }
    const fields = {
        ...FAR,
        hole_diameter: 0.6,
        hole_offset_x: 0.5,
        hole_offset_y: 0.5
    }
    const earlier = drilledPad(
        ANGLE.map(([x, y]) => [FAR.x + x, FAR.y + y]),
        fields
    )
    const current = drilledPad(ANGLE, {
        ...fields,
        pad_outline_origin: 'position'
    })
    for (const pad of [earlier, current]) {
        // KiCad counts `y` down, exported boards count it up.
        await assertAngleAtPad([source, pad], 0, ([x, y]) => [x, 0 - y])
    }
})
