import assert from 'node:assert/strict'
import test from 'node:test'

import * as THREE from 'three'

import { PcbAssemblyPadMeshBuilder } from '../src/PcbAssemblyPadMeshBuilder.mjs'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dCopperFactory } from '../src/PcbScene3dCopperFactory.mjs'

const MM = 1 / 0.0254

/**
 * Builds the pads of an invented board with one part on each side.
 * @param {string} software Program that the rows name.
 * @param {object[]} rows Pad rows.
 * @returns {object[]} Pads of the scene.
 */
function buildPads(software, rows) {
    return PcbScene3dCircuitJsonAdapter.build([
        { type: 'source_project_metadata', software_used_string: software },
        {
            type: 'pcb_board',
            pcb_board_id: 'board',
            center: { x: 0, y: 0 },
            width: 60,
            height: 40,
            thickness: 1.6
        },
        ...['top', 'bottom'].map((layer) => ({
            type: 'pcb_component',
            pcb_component_id: layer + '-part',
            source_component_id: layer + '-source',
            center: { x: 0, y: 0 },
            layer,
            rotation: 30,
            width: 7,
            height: 3
        })),
        ...rows
    ]).detail.pads
}

/**
 * Describes one turned pad without a hole.
 * @param {'top' | 'bottom'} layer Board side.
 * @param {string} [part] Part id.
 * @returns {object}
 */
function smtPad(layer, part = layer + '-part') {
    return {
        type: 'pcb_smtpad',
        pcb_smtpad_id: layer + part,
        pcb_component_id: part,
        shape: 'rotated_rect',
        x: 5,
        y: 5,
        width: 4,
        height: 1,
        ccw_rotation: 30,
        layer
    }
}

/**
 * Describes one turned pad with a slot beside its center.
 * @param {string} part Part id.
 * @returns {object}
 */
function platedHole(part) {
    return {
        type: 'pcb_plated_hole',
        pcb_plated_hole_id: part + '-hole',
        pcb_component_id: part,
        shape: 'rotated_pill_hole_with_rect_pad',
        hole_shape: 'rotated_pill',
        pad_shape: 'rect',
        x: 5,
        y: 5,
        hole_width: 1.2,
        hole_height: 0.5,
        hole_offset_x: 0.5,
        hole_offset_y: 0.25,
        hole_ccw_rotation: 75,
        rect_pad_width: 4,
        rect_pad_height: 2,
        rect_ccw_rotation: 30,
        layers: ['top', 'bottom']
    }
}

/**
 * Normalizes one angle into the range from 0 to 360 degrees.
 * @param {number} angle Angle in degrees.
 * @returns {number}
 */
function turn(angle) {
    return ((Math.round(angle) % 360) + 360) % 360
}

/**
 * Collects the outline corners of pad copper as seen from above, by angle.
 * @param {number[][]} vertices Copper vertices.
 * @returns {string[]}
 */
function corners(vertices) {
    return [
        ...new Set(vertices.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)))
    ]
        .map((corner) => corner.replaceAll('-0.0', '0.0'))
        .sort()
}

/**
 * Builds the pads of one board face for the 3D view.
 * @param {object[]} pads Scene pads.
 * @param {'top' | 'bottom'} side Board side.
 * @returns {number[][]} Vertices in the scene.
 */
function viewVertices(pads, side) {
    const group = PcbScene3dCopperFactory.buildGroup(
        THREE,
        { pads },
        32,
        -32,
        (x, y) => ({ x, y })
    )
    const vertices = []
    group.updateMatrixWorld(true)
    group.traverse((node) => {
        const positions = node.geometry?.attributes?.position
        for (let index = 0; index < (positions?.count || 0); index += 1) {
            vertices.push(
                new THREE.Vector3()
                    .fromBufferAttribute(positions, index)
                    .applyMatrix4(node.matrixWorld)
                    .toArray()
            )
        }
    })
    return vertices.filter(([, , z]) => (side === 'top' ? z > 0 : z < 0))
}

test('pads of KiCad boards turn as their part side counts angles', () => {
    const pads = buildPads('KiCad', [
        smtPad('top'),
        smtPad('bottom'),
        smtPad('top', ''),
        smtPad('bottom', '')
    ])

    assert.deepEqual(
        pads.map((pad) => turn(pad.rotation)),
        [330, 30, 330, 30]
    )
})

test('drilled pads of KiCad boards follow the side of their part', () => {
    const pads = buildPads('KiCad', [
        platedHole('top-part'),
        platedHole('bottom-part')
    ])

    assert.deepEqual(
        pads.map((pad) => [turn(pad.rotation), turn(pad.holeRotation)]),
        [
            [330, 285],
            [30, 75]
        ]
    )
})

test('pads of other programs keep the angles of their rows', () => {
    for (const software of ['another program', 'Altium Designer']) {
        const pads = buildPads(software, [
            smtPad('top'),
            smtPad('bottom'),
            platedHole('bottom-part')
        ])

        assert.deepEqual(
            pads.map((pad) => turn(pad.rotation)),
            [30, 30, 30],
            software
        )
    }
})

test('both faces of a turned pad cover the same board area in the view', () => {
    const pad = {
        x: 100,
        y: 50,
        rotation: 30,
        shapeTop: 2,
        shapeMid: 2,
        shapeBottom: 2,
        sizeTopX: 80,
        sizeTopY: 20,
        sizeMidX: 80,
        sizeMidY: 20,
        sizeBottomX: 80,
        sizeBottomY: 20,
        holeDiameter: 0
    }
    const angle = Math.PI / 6
    const expected = corners(
        [
            [-40, -10],
            [40, -10],
            [40, 10],
            [-40, 10]
        ].map(([x, y]) => [
            100 + x * Math.cos(angle) - y * Math.sin(angle),
            50 + x * Math.sin(angle) + y * Math.cos(angle)
        ])
    )

    for (const side of /** @type {const} */ (['top', 'bottom'])) {
        const [mesh] = PcbAssemblyPadMeshBuilder.buildAll(
            'pad',
            pad,
            side,
            0,
            2,
            [1, 1, 1]
        )
        assert.deepEqual(corners(viewVertices([pad], side)), expected, side)
        assert.deepEqual(corners(mesh.vertices), expected, side)
    }
})

test('exported pads keep a drill beside their center where the board has it', () => {
    const [pad] = buildPads('another program', [
        {
            ...platedHole('top-part'),
            shape: 'circular_hole_with_rect_pad',
            hole_shape: 'circle',
            hole_diameter: 0.6,
            hole_width: undefined,
            hole_height: undefined,
            hole_ccw_rotation: undefined
        }
    ])
    const [mesh] = PcbAssemblyPadMeshBuilder.buildAll(
        'pad',
        pad,
        'top',
        0,
        2,
        [1, 1, 1]
    )
    const drill = [5.5 * MM, 5.25 * MM]
    const reach = Math.min(
        ...mesh.vertices.map(([x, y]) => Math.hypot(x - drill[0], y - drill[1]))
    )
    const ends = mesh.vertices.filter(
        ([x, y]) => Math.hypot(x - drill[0], y - drill[1]) < 0.4 * MM
    )
    const center = [0, 1].map((axis) => {
        const values = ends.map((vertex) => vertex[axis])
        return (Math.min(...values) + Math.max(...values)) / 2
    })

    assert.ok(reach > 0.25 * MM)
    assert.ok(Math.abs(center[0] - drill[0]) < 0.5)
    assert.ok(Math.abs(center[1] - drill[1]) < 0.5)
})

test('exported square pads stay square when the source leaves the corner shape empty', () => {
    for (const side of /** @type {const} */ (['top', 'bottom'])) {
        const [mesh] = PcbAssemblyPadMeshBuilder.buildAll(
            'pad',
            {
                x: 0,
                y: 0,
                shapeTop: 2,
                shapeBottom: 2,
                sizeTopX: 40,
                sizeTopY: 40,
                sizeBottomX: 40,
                sizeBottomY: 40,
                roundedRectShapeTop: null,
                roundedRectShapeBottom: null
            },
            side,
            0,
            2,
            [1, 1, 1]
        )
        assert.equal(corners(mesh.vertices).length, 4, side)
    }
})
