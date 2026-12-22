import assert from 'node:assert/strict'
import test from 'node:test'

import * as THREE from 'three'

import { PcbAssemblySceneFrame } from '../src/PcbAssemblySceneFrame.mjs'
import { PcbScene3dCameraRig } from '../src/PcbScene3dCameraRig.mjs'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dCopperTextFactory } from '../src/PcbScene3dCopperTextFactory.mjs'
import { PcbScene3dFallbackBodyFactory } from '../src/PcbScene3dFallbackBodyFactory.mjs'
import { PcbScene3dModelSeatingPolicy } from '../src/PcbScene3dModelSeatingPolicy.mjs'
import { PcbScene3dRuntime } from '../src/PcbScene3dRuntime.mjs'
import { PcbScene3dSelectionMarkerFactory } from '../src/PcbScene3dSelectionMarkerFactory.mjs'
import { AssemblyExportFixtures as Fixtures } from './helpers/AssemblyExportFixtures.mjs'

const PROGRAMS = ['another program', 'KiCad', 'Altium Designer']

/** A model of two separate wedges, the second one apart from the first. */
const TWO_WEDGES = {
    ...Fixtures.wedgeModel(),
    payloadText:
        Fixtures.wedgeText() +
        'Transform { translation 5 2 1 children [' +
        Fixtures.wedgeText().replace('#VRML V2.0 utf8', '') +
        '] }'
}

/**
 * Builds an invented CircuitJSON board with one turned part off its center.
 * @param {string} software Program that the rows name.
 * @param {{ layer?: string, model?: object | null, rows?: object[] }} [options] Side, further model fields and further rows.
 * @returns {object}
 */
function buildScene(software, { layer = 'top', model = {}, rows = [] } = {}) {
    const z = layer === 'top' ? 0.8 : -0.8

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
                center: { x: 10.16, y: 5.08 },
                layer,
                rotation: 30,
                width: 7,
                height: 3
            },
            ...(model
                ? [
                      {
                          type: 'cad_component',
                          cad_component_id: 'model',
                          pcb_component_id: 'part',
                          source_component_id: 'source',
                          position: { x: 10.16, y: 5.08, z },
                          rotation: { x: 0, y: 0, z: 30 },
                          model_wrl_url: 'wedges.wrl',
                          model_unit_to_mm_scale_factor: 2.54,
                          ...model
                      }
                  ]
                : []),
            ...rows
        ],
        { modelUrlResolver: () => TWO_WEDGES }
    )
}

/**
 * Lists the vertices of the exported parts of one scene.
 * @param {object} scene Scene description.
 * @param {string} prefix Start of the mesh names.
 * @returns {Promise<number[][]>}
 */
async function exportedVertices(scene, prefix) {
    const { meshes } = await Fixtures.export(scene)
    const parts = meshes.filter((mesh) => mesh.name.startsWith(prefix))
    assert.ok(parts.length > 0, prefix)
    return parts.flatMap((mesh) => mesh.vertices)
}

/**
 * Brings a group into the frame in which the 3D view shows it.
 * @param {THREE.Object3D} group Group in the axes of the scene.
 * @param {object} scene Scene description.
 * @returns {number[][]} Shown vertices.
 */
function shownVertices(group, scene) {
    const { x, y, z } = PcbScene3dRuntime.resolveViewScale('isometric', scene)
    const root = new THREE.Group()
    root.scale.set(x, y, z)
    root.add(group)
    root.updateMatrixWorld(true)
    const vertices = []
    group.traverse((part) => {
        const positions = part.geometry?.attributes?.position
        for (let index = 0; index < (positions?.count || 0); index += 1) {
            vertices.push(
                new THREE.Vector3()
                    .fromBufferAttribute(positions, index)
                    .applyMatrix4(part.matrixWorld)
                    .toArray()
            )
        }
    })
    return vertices
}

/**
 * Measures how far points reach in several directions seen from the top.
 * @param {number[][]} vertices Vertices.
 * @returns {number[]}
 */
function reach(vertices) {
    return [0, 30, 60, 90, 120, 150].flatMap((degrees) => {
        const angle = (degrees * Math.PI) / 180
        const values = vertices.map(
            ([x, y]) => x * Math.cos(angle) + y * Math.sin(angle)
        )
        return [Math.min(...values), Math.max(...values)].map(Math.round)
    })
}

test('the view mirrors only scenes that count y down', () => {
    for (const [scene, y] of [
        [buildScene('another program'), 1],
        [buildScene('KiCad'), -1],
        [buildScene('Altium Designer'), -1],
        [{ coordinateSystem: 'kicad-3d-y-up' }, 1],
        [{ yAxis: 'up' }, 1],
        [{ yAxis: 'down' }, -1],
        [{}, -1]
    ]) {
        const scale = PcbScene3dRuntime.resolveViewScale('isometric', scene)

        assert.equal(Math.sign(scale.x * scale.y * scale.z), y)
        assert.equal(PcbAssemblySceneFrame.resolve(scene).ySign, y)
    }
})

test('the bottom view keeps the turn of the board for both directions of y', () => {
    const upOf = (scene) =>
        PcbScene3dCameraRig.resolvePreset('bottom', scene).up.y

    assert.equal(upOf(buildScene('another program')), 1)
    assert.equal(upOf(buildScene('KiCad')), -1)
    assert.equal(upOf({}), -1)
})

test('view and export show the models of CircuitJSON at the same place', async () => {
    for (const software of PROGRAMS) {
        for (const layer of ['top', 'bottom']) {
            const scene = buildScene(software, { layer })

            assert.deepEqual(
                Fixtures.distinct(await Fixtures.shownVertices(scene)),
                Fixtures.distinct(
                    await exportedVertices(scene, 'component-U1')
                ),
                software + ' ' + layer
            )
        }
    }
})

test('view and export align models in the same way', async () => {
    const size = { model_size: { x: 5, y: 6, z: 2 } }
    const variants = [
        ...['x+', 'x-', 'y+', 'y-', 'z-'].map((direction) => ({
            model_board_normal_direction: direction
        })),
        { model_origin_alignment: 'center' },
        { model_origin_alignment: 'center_of_component_on_board_surface' },
        { model_origin_position: { x: 1, y: 2, z: 0.5 } },
        size,
        { ...size, model_object_fit: 'fill_bounds' },
        {
            ...size,
            model_object_fit: 'fill_bounds',
            model_board_normal_direction: 'y+',
            model_origin_alignment: 'center'
        }
    ]
    const plain = Fixtures.distinct(
        await Fixtures.shownVertices(buildScene('another program'))
    )
    for (const model of variants) {
        for (const layer of ['top', 'bottom']) {
            const scene = buildScene('another program', { layer, model })
            const shown = Fixtures.distinct(await Fixtures.shownVertices(scene))
            const name = JSON.stringify(model) + ' ' + layer

            assert.deepEqual(
                shown,
                Fixtures.distinct(
                    await exportedVertices(scene, 'component-U1')
                ),
                name
            )
            assert.notDeepEqual(shown, plain, name)
        }
    }
})

test('a stated size holds for all meshes of a model together', async () => {
    const vertices = await Fixtures.shownVertices(
        buildScene('another program', {
            model: {
                rotation: { x: 0, y: 0, z: 0 },
                model_size: { x: 5.08, y: 2.54, z: 1.27 },
                model_object_fit: 'fill_bounds'
            }
        })
    )
    const sizes = [0, 1, 2].map((axis) => {
        const values = vertices.map((vertex) => vertex[axis])
        return Math.round(Math.max(...values) - Math.min(...values))
    })

    assert.deepEqual(sizes, [200, 100, 50])
})

test('generated bodies turn in the view as in the export', async () => {
    for (const software of PROGRAMS) {
        for (const layer of ['top', 'bottom']) {
            const scene = buildScene(software, { layer, model: null })
            const [component] = scene.components
            const { rootGroup } = PcbScene3dFallbackBodyFactory.build(
                THREE,
                component,
                { sceneDescription: scene }
            )

            assert.equal(component.rotationDeg, 30)
            assert.deepEqual(
                reach(shownVertices(rootGroup, scene)),
                reach(await exportedVertices(scene, 'component-U1')),
                software + ' ' + layer
            )
        }
    }
})

test('models of other programs stay at the height their rows state', () => {
    const up = buildScene('another program')
    const skips = (scene, placement) =>
        PcbScene3dModelSeatingPolicy.shouldSkipGenericSeating(scene, placement)

    assert.equal(skips(up, {}), true)
    // A model that a companion file adds has no stated height.
    assert.equal(skips(up, { seatOnBoard: true }), false)
    assert.equal(skips(buildScene('Altium Designer'), {}), false)
    assert.equal(
        skips(buildScene('Altium Designer'), {
            modelTransform: { originAlignment: 'center' }
        }),
        true
    )
    assert.equal(skips({}, {}), false)
})

test('the marker of a part without pads lies on the part', () => {
    for (const software of PROGRAMS) {
        const marker = PcbScene3dSelectionMarkerFactory.build(
            THREE,
            buildScene(software, { model: null }),
            'U1',
            (x, y) => ({ x, y })
        )
        const { min, max } = new THREE.Box3().setFromObject(marker)

        // The part stands at 10.16 and 5.08 mm in the axes of its rows.
        assert.equal(Math.round((min.x + max.x) / 2), 400, software)
        assert.equal(Math.round((min.y + max.y) / 2), 200, software)
    }
})

test('texts of boards that count y up read as those that count it down', () => {
    /**
     * Draws the letter L around the origin as the view shows it.
     * @param {object} fields Further fields of the text.
     * @param {number} ySign Direction in which the view shows `y`.
     * @returns {number[][]}
     */
    const draw = (fields, ySign) => {
        const text = {
            x: 0,
            y: 0,
            value: 'L',
            sizeX: 100,
            sizeY: 100,
            thickness: 10,
            hAlign: 'left',
            vAlign: 'center',
            ...fields
        }
        const group = PcbScene3dCopperTextFactory.buildGroup(
            THREE,
            [text],
            1,
            (x, y) => ({ x, y: y * ySign }),
            { filterSide: false }
        )
        const [{ geometry }] = group.children
        const { position } = geometry.attributes
        return Array.from({ length: position.count }, (_, index) => [
            position.getX(index),
            position.getY(index),
            0
        ])
    }
    const up = draw({ yAxis: 'up' }, 1)
    const heights = up.map(([, y]) => y)
    const right = up.reduce((best, point) =>
        point[0] > best[0] ? point : best
    )

    // The foot of the letter lies at its lower right.
    assert.ok(right[1] < (Math.min(...heights) + Math.max(...heights)) / 2)
    for (const fields of [{}, { rotation: 30 }, { mirrored: true }]) {
        assert.deepEqual(
            Fixtures.distinct(draw({ ...fields, yAxis: 'up' }, 1)),
            Fixtures.distinct(draw(fields, -1)),
            JSON.stringify(fields)
        )
    }
})
