import assert from 'node:assert/strict'
import test from 'node:test'

import * as THREE from 'three'

import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dModelBoardRotation } from '../src/PcbScene3dModelBoardRotation.mjs'
import { AssemblyExportFixtures as Fixtures } from './helpers/AssemblyExportFixtures.mjs'

const POSITION_MIL = [400, 200]
const WEDGE_MIL = [
    [0, 0, 0],
    [300, 0, 0],
    [0, 100, 0],
    [0, 0, 200]
]
const SURFACE_MIL = 0.8 / 0.0254
// Turns of the model in its part: none, one axis, and all axes.
const MODEL_TURNS = [
    [0, 0, 0],
    [0, 0, 40],
    [90, 0, 0],
    [0, 90, 0],
    [0, -90, 0],
    [180, 0, 0],
    [20, 0, 0],
    [15, 25, 70],
    [90, 0, 90],
    [120, 200, 310]
]

/**
 * Composes the rotation of a model as programs for CircuitJSON write it: the
 * turn of a part on the bottom counts the other way, and the part is turned
 * over around `y`.
 * @param {string} layer Side of the board.
 * @param {number} turn Counter-clockwise turn of the part.
 * @param {number[]} model Turn of the model in its part.
 * @returns {{ x: number, y: number, z: number }}
 */
function writtenRotation(layer, turn, [x, y, z]) {
    return layer === 'bottom'
        ? { x, y: y + 180, z: z - turn }
        : { x, y, z: z + turn }
}

/**
 * Builds an invented board with one part and its model.
 * @param {{ software?: string, layer?: string, turn?: number, model?: object }} options Program that the rows name, side and turn of the part, and further model fields.
 * @returns {object}
 */
function buildScene({
    software = 'another program',
    layer = 'top',
    turn = 0,
    model = {}
}) {
    const [x, y] = POSITION_MIL.map((value) => value * 0.0254)

    return PcbScene3dCircuitJsonAdapter.build(
        [
            {
                type: 'source_project_metadata',
                software_used_string: software
            },
            {
                type: 'pcb_board',
                pcb_board_id: 'board',
                center: { x: 0, y: 0 },
                width: 50.8,
                height: 25.4,
                thickness: 1.6
            },
            {
                type: 'source_component',
                source_component_id: 'source',
                name: 'U1',
                ftype: 'simple_chip'
            },
            {
                type: 'pcb_component',
                pcb_component_id: 'part',
                source_component_id: 'source',
                center: { x, y },
                layer,
                rotation: turn,
                width: 7,
                height: 3
            },
            {
                type: 'cad_component',
                cad_component_id: 'model',
                pcb_component_id: 'part',
                source_component_id: 'source',
                position: { x, y, z: layer === 'top' ? 0.8 : -0.8 },
                model_wrl_url: 'wedge.wrl',
                model_unit_to_mm_scale_factor: 2.54,
                ...model
            }
        ],
        { modelUrlResolver: () => Fixtures.wedgeModel() }
    )
}

/**
 * Lists where the corners of the wedge belong.
 * @param {string} layer Side of the board.
 * @param {{ x: number, y: number, z: number }} rotation Intrinsic angles in degrees.
 * @returns {string[]}
 */
function expectedVertices(layer, rotation) {
    const angles = [rotation.x, rotation.y, rotation.z].map(
        THREE.MathUtils.degToRad
    )
    const position = new THREE.Vector3(
        ...POSITION_MIL,
        layer === 'top' ? SURFACE_MIL : -SURFACE_MIL
    )

    return Fixtures.distinct(
        WEDGE_MIL.map((corner) =>
            new THREE.Vector3(...corner)
                .applyEuler(new THREE.Euler(...angles, 'XYZ'))
                .add(position)
                .toArray()
        )
    )
}

/**
 * Checks that the view and the export show a model at the same place.
 * @param {object} scene Scene description.
 * @param {string[]} expected Expected vertices.
 * @param {string} name Name of the case.
 * @returns {Promise<void>}
 */
async function assertPlaced(scene, expected, name) {
    const { meshes } = await Fixtures.export(scene)
    const model = meshes.find((mesh) => mesh.name === 'component-U1')

    assert.ok(model, name)
    assert.ok(Fixtures.volume(model) > 0, name)
    assert.deepEqual(
        Fixtures.distinct(model.vertices),
        expected,
        'export: ' + name
    )
    assert.deepEqual(
        Fixtures.distinct(await Fixtures.shownVertices(scene)),
        expected,
        'view: ' + name
    )
}

test('models follow the whole rotation of a CircuitJSON row on both sides', async () => {
    for (const layer of ['top', 'bottom']) {
        for (const turn of [0, 30, 200]) {
            for (const model of MODEL_TURNS) {
                const rotation = writtenRotation(layer, turn, model)

                await assertPlaced(
                    buildScene({ layer, turn, model: { rotation } }),
                    expectedVertices(layer, rotation),
                    `${layer} ${turn} ${model}`
                )
            }
        }
    }
})

test('the other steps of the model alignment come before the rotation', async () => {
    const rotation = { x: 15, y: 205, z: 40 }
    const origin = { x: 1.27, y: 0.508, z: 0.254 }
    const position = new THREE.Vector3(...POSITION_MIL, -SURFACE_MIL)
    const angles = [15, 205, 40].map(THREE.MathUtils.degToRad)
    const expected = Fixtures.distinct(
        WEDGE_MIL.map(([x, y, z]) =>
            new THREE.Vector3(x - 50, y - 20, z - 10)
                .applyEuler(new THREE.Euler(...angles, 'XYZ'))
                .add(position)
                .toArray()
        )
    )

    await assertPlaced(
        buildScene({
            layer: 'bottom',
            model: { rotation, model_origin_position: origin }
        }),
        expected,
        'origin'
    )
})

test('a model without a stated rotation follows its part', async () => {
    for (const [layer, side, z] of [
        ['top', 0, 30],
        ['bottom', 180, -30]
    ]) {
        await assertPlaced(
            buildScene({ layer, turn: 30 }),
            expectedVertices(layer, { x: side, y: 0, z }),
            layer
        )
    }
})

test('rows of KiCad and Altium boards keep the side of the layer', () => {
    for (const software of ['KiCad', 'Altium Designer']) {
        for (const layer of ['top', 'bottom']) {
            const [placement] = buildScene({
                software,
                layer,
                model: { rotation: { x: 0, y: 0, z: 30 } }
            }).externalPlacements

            assert.equal(placement.rotationDeg, 30)
            assert.equal(placement.mountSide, layer)
            assert.equal('tiltDeg' in placement, false)
        }
    }
})

test('a plain turn needs no tilt, on the bottom neither', () => {
    const { split } = PcbScene3dModelBoardRotation

    assert.deepEqual(split({ x: 0, y: 0, z: 30 }, 'top'), { rotationDeg: 30 })
    assert.deepEqual(split({ x: 180, y: 0, z: -30 }, 'bottom'), {
        rotationDeg: 30
    })
    assert.deepEqual(split({ x: 0, y: 180, z: -30 }, 'bottom'), {
        rotationDeg: -150
    })
})

test('a tilt and a turn give back the stated rotation', () => {
    for (const mountSide of ['top', 'bottom']) {
        for (const [x, y, z] of MODEL_TURNS) {
            const { rotationDeg, tiltDeg } = PcbScene3dModelBoardRotation.split(
                { x, y, z },
                mountSide
            )
            const flip = mountSide === 'bottom' ? 180 : 0
            const parts = [
                { x: 0, y: 0, z: rotationDeg },
                { x: flip, y: 0, z: 0 },
                tiltDeg
            ].map(PcbScene3dModelBoardRotation.matrix)
            const wanted = PcbScene3dModelBoardRotation.matrix({ x, y, z })

            for (const [px, py, pz] of WEDGE_MIL) {
                const point = { x: px, y: py, z: pz }
                const turned = parts.reduceRight(
                    (result, part) =>
                        PcbScene3dModelBoardRotation.apply(part, result),
                    point
                )
                const stated = PcbScene3dModelBoardRotation.apply(wanted, point)
                for (const axis of ['x', 'y', 'z']) {
                    assert.ok(
                        Math.abs(turned[axis] - stated[axis]) < 1e-5,
                        `${mountSide} ${x} ${y} ${z}`
                    )
                }
            }
        }
    }
})
