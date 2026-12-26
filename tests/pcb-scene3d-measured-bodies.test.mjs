import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'

import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dPadFactory } from '../src/PcbScene3dPadFactory.mjs'
import { PcbScene3dFallbackBodyFactory } from '../src/PcbScene3dFallbackBodyFactory.mjs'
import { PcbScene3dSelectionMarkerFactory } from '../src/PcbScene3dSelectionMarkerFactory.mjs'

const MIL_PER_MM = 1000 / 25.4

/**
 * Builds a scene of one part on a board of 40 x 40 mm.
 * @param {object[]} rows Rows of pads, holes and models.
 * @param {object} [component] Fields of the part.
 * @param {string} [software] Program that wrote the board.
 * @param {object} [source] Fields that tell what the part is.
 * @returns {object}
 */
function buildScene(
    rows,
    component = {},
    software = 'KiCad',
    source = { ftype: 'simple_chip' }
) {
    return PcbScene3dCircuitJsonAdapter.build([
        { type: 'source_project_metadata', software_used_string: software },
        {
            type: 'pcb_board',
            pcb_board_id: 'board_1',
            center: { x: 0, y: 0 },
            width: 40,
            height: 40,
            thickness: 1.6
        },
        {
            type: 'source_component',
            source_component_id: 'source_1',
            name: 'X1',
            ...source
        },
        {
            type: 'pcb_component',
            pcb_component_id: 'part_1',
            source_component_id: 'source_1',
            center: { x: 5, y: 3 },
            layer: 'top',
            rotation: 0,
            width: 0,
            height: 0,
            ...component
        },
        ...rows.map((row) => ({ pcb_component_id: 'part_1', ...row }))
    ])
}

/**
 * Builds a rectangular SMT pad.
 * @param {string} pin Pin name.
 * @param {number} x Middle.
 * @param {number} y Middle.
 * @param {object} [fields] More fields.
 * @returns {object}
 */
function pad(pin, x, y, fields = {}) {
    return {
        type: 'pcb_smtpad',
        pcb_smtpad_id: `pad_${pin}_${x}_${y}`,
        port_hints: [pin],
        layer: 'top',
        shape: 'rect',
        width: 1,
        height: 2,
        x,
        y,
        ...fields
    }
}

const MODEL_ROW = {
    type: 'cad_component',
    cad_component_id: 'model_1',
    layer: 'top',
    position: { x: 5, y: 3, z: 0.8 },
    model_wrl_url: 'models/missing.wrl'
}

/**
 * Measures the simple body of the only part as it is drawn in 3D.
 * @param {object} scene Scene description.
 * @returns {{ min: number[], max: number[] }} Box in millimeters from the middle of the board.
 */
function drawnBox(scene) {
    const { rootGroup } = PcbScene3dFallbackBodyFactory.build(
        THREE,
        scene.components[0],
        { sceneDescription: scene }
    )
    rootGroup.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(rootGroup, true)
    const toMm = (point) =>
        point.toArray().map((value) => Number((value / MIL_PER_MM).toFixed(4)))
    return { min: toMm(box.min), max: toMm(box.max) }
}

/**
 * Resolves the selection frame of the only part.
 * @param {object} scene Scene description.
 * @returns {number[]} Least x, least y, largest x, largest y and height in millimeters.
 */
function markerBox(scene) {
    const marker = PcbScene3dSelectionMarkerFactory.build(
        THREE,
        scene,
        'X1',
        (x, y) => ({ x, y })
    )
    const box = new THREE.Box3().setFromObject(marker)
    return [box.min.x, box.min.y, box.max.x, box.max.y, box.max.z].map(
        (value) => Number((value / MIL_PER_MM).toFixed(2))
    )
}

test('Parts without a stated size get a body that covers their pads', () => {
    const scene = buildScene([pad('1', 5, 3), pad('2', 5, 9), MODEL_ROW])

    // The body covers both pads and starts at the exposed copper face.
    const z = PcbScene3dPadFactory.surfaceZ(scene.board, 0) / MIL_PER_MM
    assert.deepEqual(drawnBox(scene), {
        min: [4.5, 2, Number(z.toFixed(4))],
        max: [5.5, 10, Number((z + 1).toFixed(4))]
    })
})

test('Pads on inner layers do not move the bodies of other parts', () => {
    const inner = pad('9', 0, 0, { layer: 'inner1', pcb_component_id: 'other' })
    const rows = [pad('1', 5, 3), pad('2', 5, 9), MODEL_ROW]
    const expected = drawnBox(buildScene(rows))
    assert.deepEqual(drawnBox(buildScene([inner, ...rows])), expected)
    assert.deepEqual(
        drawnBox(
            buildScene([{ ...inner, pcb_component_id: 'part_1' }, ...rows])
        ),
        expected
    )
})

test('Bodies of large parts keep a common height', () => {
    const scene = buildScene([pad('1', 0, 0), pad('2', 10, 10), MODEL_ROW])
    const { min, max } = drawnBox(scene)

    assert.deepEqual([max[0] - min[0], max[1] - min[1]], [11, 12])
    assert.equal(Number((max[2] - min[2]).toFixed(3)), 1.524)
})

test('Measured bodies turn with their part on both sides of the board', () => {
    const turned = (x, y, angle) => ({
        x: 5 + x * Math.cos(angle) - y * Math.sin(angle),
        y: 3 + x * Math.sin(angle) + y * Math.cos(angle)
    })
    for (const [software, layer, rotation, sense, padRotation] of [
        // Rows of KiCad count `y` down and angles counter-clockwise.
        ['KiCad', 'top', 30, -1, 30],
        ['KiCad', 'bottom', 30, -1, -30],
        ['Altium Designer', 'top', 30, -1, 30],
        ['another program', 'top', 30, 1, 30],
        ['another program', 'bottom', 30, 1, 30]
    ]) {
        const angle =
            ((software === 'Altium Designer' ? -1 : 1) *
                sense *
                rotation *
                Math.PI) /
            180
        const pads = ['1', '2'].map((pin, index) => {
            const { x, y } = turned(index * 6, 0, angle)
            return pad(pin, x, y, { layer, ccw_rotation: padRotation })
        })
        const scene = buildScene(
            [...pads, { ...MODEL_ROW, layer }],
            { layer, rotation },
            software
        )
        const [component] = scene.components
        const { sizeMil } = component.measuredBody.body
        const middle = turned(3, 0, angle)

        assert.deepEqual(
            [sizeMil.width, sizeMil.depth].map((value) =>
                Number((value / MIL_PER_MM).toFixed(3))
            ),
            [7, 2],
            `${software} ${layer}`
        )
        assert.ok(
            Math.abs(
                component.measuredBody.positionMil.x / MIL_PER_MM - middle.x
            ) < 0.001
        )
        assert.ok(
            Math.abs(
                component.measuredBody.positionMil.y / MIL_PER_MM - middle.y
            ) < 0.001
        )
        assert.equal(
            Math.sign(component.measuredBody.positionMil.z),
            layer === 'bottom' ? -1 : 1
        )
    }
})

test('Parts with a single pin and no model have no body', () => {
    const testPoint = buildScene([pad('1', 5, 3)])
    const mountingHole = buildScene([
        ...[
            [5, 3, 6],
            [3, 3, 0.8],
            [7, 3, 0.8]
        ].map(([x, y, diameter]) => ({
            type: 'pcb_plated_hole',
            pcb_plated_hole_id: `hole_${x}`,
            port_hints: ['1'],
            shape: 'circle',
            outer_diameter: diameter,
            hole_diameter: diameter / 2,
            x,
            y
        }))
    ])
    const drilledHole = buildScene([
        {
            type: 'pcb_hole',
            pcb_hole_id: 'hole_1',
            hole_shape: 'circle',
            hole_diameter: 3,
            x: 5,
            y: 3
        }
    ])
    const text = buildScene([])

    for (const scene of [testPoint, mountingHole, drilledHole, text]) {
        assert.equal(scene.components[0].renderFallbackBody, false)
    }
    // The frame of a selected one still surrounds its copper or hole and lies
    // on the board.
    assert.deepEqual(markerBox(testPoint), [4.3, 1.8, 5.7, 4.2, 1])
    assert.deepEqual(markerBox(mountingHole), [1.8, -0.2, 8.2, 6.2, 1])
    assert.deepEqual(markerBox(drilledHole), [3.3, 1.3, 6.7, 4.7, 1])
})

test('The selection frame surrounds the pads of a part without a stated size', () => {
    const scene = buildScene([pad('1', 5, 3), pad('2', 5, 9), MODEL_ROW])

    assert.deepEqual(markerBox(scene), [4.3, 1.8, 5.7, 10.2, 2])
})

test('Stated sizes and known packages stay as they are', () => {
    const pads = [pad('1', 5, 3), pad('2', 5, 9)]
    const stated = buildScene([...pads, MODEL_ROW], { width: 3, height: 4 })
    const boxed = buildScene([
        ...pads,
        { ...MODEL_ROW, model_size: { x: 3, y: 4, z: 2 } }
    ])
    const named = buildScene([
        ...pads,
        { ...MODEL_ROW, model_wrl_url: '', footprinter_string: 'soic8' }
    ])

    for (const scene of [stated, boxed, named]) {
        assert.equal(scene.components[0].measuredBody, undefined)
        assert.notEqual(scene.components[0].renderFallbackBody, false)
    }
    assert.equal(named.components[0].body.family, 'soic')
})

test('A part type without the name of a package does not state a size', () => {
    const rows = [pad('1', 5, 3), pad('2', 5, 9), pad('3', 5, 15)]
    const typed = buildScene(rows, {}, 'KiCad', {
        ftype: 'simple_pin_header',
        pin_count: 3,
        gender: 'male'
    })

    assert.deepEqual(drawnBox(typed), drawnBox(buildScene(rows)))
    assert.equal(drawnBox(typed).max[1], 16)
})

test('Measured bodies do not change what models are placed with', () => {
    const [component] = buildScene([
        pad('1', 5, 3),
        pad('2', 5, 9),
        MODEL_ROW
    ]).components

    assert.deepEqual(component.body.sizeMil, {
        width: 20,
        depth: 20,
        height: 60
    })
    assert.equal(
        (component.boardPositionMil.y / MIL_PER_MM).toFixed(3),
        '3.000'
    )
})

test('Exports only contain measured bodies in place of a model', async () => {
    const pads = [pad('1', 5, 3), pad('2', 5, 9)]
    const names = async (scene, options) =>
        (await PcbAssemblyGeometryBuilder.build(scene, options)).meshes
            .map((mesh) => mesh.name)
            .filter((name) => name.startsWith('component-'))

    assert.deepEqual(await names(buildScene(pads), {}), [])
    assert.deepEqual(
        await names(buildScene([...pads, MODEL_ROW]), { includeModels: false }),
        ['component-X1-body']
    )

    const { meshes } = await PcbAssemblyGeometryBuilder.build(
        buildScene([...pads, MODEL_ROW]),
        { includeModels: false }
    )
    const { vertices } = meshes.find((mesh) => mesh.name.endsWith('-body'))
    const reach = (axis) =>
        [Math.min, Math.max].map((pick) =>
            Number(
                (
                    pick(...vertices.map((vertex) => vertex[axis])) / MIL_PER_MM
                ).toFixed(3)
            )
        )
    assert.deepEqual(
        [reach(0), reach(1)],
        [
            [4.5, 5.5],
            [-10, -2]
        ]
    )
})
