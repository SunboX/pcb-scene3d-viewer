import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'

const CORNERS = [
    { x: 1, y: 1 },
    { x: 4, y: 1 },
    { x: 4, y: 3 }
]

/** Rows that a scene is built from, with and without notes. */
const SCENE_ROWS = [
    { type: 'source_project_metadata', software_used_string: 'KiCad' },
    {
        type: 'pcb_board',
        pcb_board_id: 'board',
        center: { x: 5, y: 5 },
        width: 30,
        height: 30,
        thickness: 1.6
    },
    { type: 'source_component', source_component_id: 'source', name: 'U1' },
    {
        type: 'pcb_component',
        pcb_component_id: 'part',
        source_component_id: 'source',
        center: { x: 2, y: 2 },
        layer: 'top',
        rotation: 0,
        width: 2,
        height: 2
    },
    {
        type: 'pcb_smtpad',
        pcb_smtpad_id: 'pad',
        pcb_component_id: 'part',
        shape: 'rect',
        layer: 'top',
        x: 2,
        y: 2,
        width: 1,
        height: 2
    },
    {
        type: 'pcb_copper_pour',
        pcb_copper_pour_id: 'area',
        shape: 'polygon',
        layer: 'bottom',
        points: CORNERS
    },
    {
        type: 'pcb_via',
        pcb_via_id: 'via',
        x: 7,
        y: 7,
        outer_diameter: 0.6,
        hole_diameter: 0.3,
        layers: ['top', 'bottom']
    },
    {
        type: 'pcb_silkscreen_path',
        pcb_silkscreen_path_id: 'line',
        layer: 'top',
        stroke_width: 0.2,
        route: CORNERS
    },
    {
        type: 'pcb_note_path',
        pcb_note_path_id: 'silk_note',
        source_layer: 'F.SilkS',
        stroke_width: 0.2,
        route: CORNERS
    }
]

/** Rows that a scene only has when it shows notes. */
const NOTE_ROWS = [
    {
        type: 'pcb_note_path',
        pcb_note_path_id: 'note',
        source_layer: 'Dwgs.User',
        stroke_width: 0.2,
        route: CORNERS
    },
    {
        type: 'pcb_courtyard_rect',
        pcb_courtyard_rect_id: 'courtyard',
        pcb_component_id: 'part',
        layer: 'top',
        center: { x: 2, y: 2 },
        width: 3,
        height: 3
    }
]

/** Rows that no scene has. */
const OTHER_ROWS = [
    { type: 'source_net', source_net_id: 'net', name: 'GND' },
    { type: 'source_port', source_port_id: 'pin', name: '1' },
    {
        type: 'pcb_port',
        pcb_port_id: 'port',
        source_port_id: 'pin',
        pcb_component_id: 'part',
        x: 2,
        y: 2,
        layers: ['top']
    },
    {
        type: 'pcb_smtpad',
        pcb_smtpad_id: 'inner_pad',
        pcb_component_id: 'part',
        shape: 'rect',
        layer: 'inner1',
        x: 9,
        y: 9,
        width: 1,
        height: 1
    },
    {
        type: 'pcb_copper_pour',
        pcb_copper_pour_id: 'plane',
        shape: 'polygon',
        layer: 'inner2',
        points: CORNERS
    },
    {
        type: 'schematic_component',
        schematic_component_id: 'symbol',
        source_component_id: 'source',
        center: { x: 0, y: 0 },
        size: { width: 1, height: 1 }
    }
]

/**
 * Mixes the rows, so that each kind stands before and behind the others.
 * @returns {object[]}
 */
function createModel() {
    const model = []
    const rows = [...OTHER_ROWS, ...NOTE_ROWS]
    SCENE_ROWS.forEach((row, index) => {
        model.push(row, ...rows.slice(index, index + 1))
    })
    return structuredClone(model)
}

test('the rows of a scene make the same scene as the whole model', () => {
    const model = createModel()
    const before = structuredClone(model)

    const rows = PcbScene3dCircuitJsonAdapter.sceneRows(model)
    assert.deepEqual(rows, SCENE_ROWS)
    assert.deepEqual(
        PcbScene3dCircuitJsonAdapter.build(rows),
        PcbScene3dCircuitJsonAdapter.build(model)
    )

    const options = { showPcbNotes: true }
    const withNotes = PcbScene3dCircuitJsonAdapter.sceneRows(model, options)
    assert.equal(withNotes.length, SCENE_ROWS.length + NOTE_ROWS.length)
    const scene = PcbScene3dCircuitJsonAdapter.build(withNotes, options)
    assert.deepEqual(scene, PcbScene3dCircuitJsonAdapter.build(model, options))
    assert.notDeepEqual(scene, PcbScene3dCircuitJsonAdapter.build(rows))
    assert.deepEqual(model, before)
})

test('no row type that a scene asks for is left out', (t) => {
    const prepared = PcbScene3dCircuitJsonAdapter.prepare(createModel())
    const asked = new Set()
    const { get } = Map.prototype
    t.mock.method(Map.prototype, 'get', function (key) {
        if (/^(?:cad|pcb|source)_[a-z_]+(?<!_ids?)$/u.test(String(key))) {
            asked.add(key)
        }
        return get.call(this, key)
    })
    const options = { showPcbNotes: true, showPcbPaste: true }
    PcbScene3dCircuitJsonAdapter.build(prepared, options)
    t.mock.restoreAll()

    assert.ok(asked.size > 30)
    for (const type of asked) {
        const row = { type, layer: 'top' }
        assert.deepEqual(
            PcbScene3dCircuitJsonAdapter.sceneRows([row], options),
            [row],
            type
        )
    }
})
