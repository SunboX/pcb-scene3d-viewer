import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbAssemblyComponentMeshBuilder } from '../src/PcbAssemblyComponentMeshBuilder.mjs'

/** One board with two footprints sharing their displayed reference. */
function sample() {
    const rows = [
        {
            type: 'pcb_board',
            pcb_board_id: 'board',
            center: { x: 0, y: 0 },
            width: 10,
            height: 10,
            thickness: 1.6
        }
    ]
    for (const id of ['left', 'right']) {
        const center = { x: id === 'left' ? -2 : 2, y: 0 }
        const source = 'source_' + id
        rows.push(
            {
                type: 'source_component',
                source_component_id: source,
                name: 'X1',
                ftype: 'simple_chip'
            },
            {
                type: 'pcb_component',
                pcb_component_id: id,
                source_component_id: source,
                layer: 'top',
                center,
                width: 1,
                height: 1
            },
            {
                type: 'pcb_smtpad',
                pcb_smtpad_id: 'pad_' + id,
                pcb_component_id: id,
                shape: 'rect',
                layer: 'top',
                ...center,
                width: 1,
                height: 1
            },
            {
                type: 'cad_component',
                cad_component_id: 'cad_' + id,
                pcb_component_id: id,
                source_component_id: source,
                position: { ...center, z: 0.8 },
                model_step_url: id + '.step'
            }
        )
    }
    return rows
}

test('unpopulated footprints keep their pads and identity without loading any of their models', () => {
    for (const owner of ['pcb_component', 'source_component']) {
        for (const flag of [
            { do_not_populate: true },
            { do_not_place: true },
            { dnp: true },
            { populated: false }
        ]) {
            const rows = sample()
            Object.assign(
                rows.find((row) => row.type === owner),
                flag
            )
            const model = rows.find((row) => row.type === 'cad_component')
            rows.push({
                ...model,
                cad_component_id: 'other',
                model_step_url: 'other.step',
                show_as_bounding_box: true
            })
            const resolved = []
            const scene = PcbScene3dCircuitJsonAdapter.build(rows, {
                modelUrlResolver(url) {
                    resolved.push(url)
                    return url
                }
            })
            assert.deepEqual(resolved, ['right.step'])
            const [left, right] = scene.components
            assert.equal(left.designator, right.designator)
            assert.notEqual(left.componentKey, right.componentKey)
            assert.equal(left.doNotPopulate, true)
            assert.equal(left.renderFallbackBody, false)
            assert.equal(left.externalModel, null)
            assert.equal(right.externalModel.name, 'right.step')
            assert.equal(scene.externalPlacements.length, 1)
            assert.equal(scene.externalPlacements[0].pcbComponentId, 'right')
            assert.deepEqual(
                scene.detail.pads.map((pad) => [
                    pad.componentIndex,
                    pad.doNotPopulate
                ]),
                [
                    [0, true],
                    [1, undefined]
                ]
            )
        }
    }
})

test('a footprint without a model or pads still obeys its population flag in assembly exports', async () => {
    const rows = sample().filter(
        (row) => row.type !== 'cad_component' && row.type !== 'pcb_smtpad'
    )
    rows.find((row) => row.type === 'source_component').do_not_populate = true
    const scene = PcbScene3dCircuitJsonAdapter.build(rows)
    const [left, right] = scene.components
    assert.equal(left.renderFallbackBody, false)
    assert.notEqual(right.renderFallbackBody, false)
    const { meshes, diagnostics } = await PcbAssemblyComponentMeshBuilder.build(
        scene,
        {
            renderFallbackBodies: true
        }
    )
    assert.equal(meshes.length, 1)
    assert.deepEqual(
        diagnostics.map(({ code }) => code),
        ['component_model_missing']
    )
})

test('a model with only a source link follows the population flag of that source', () => {
    const rows = sample().filter(
        (row) => row.type !== 'pcb_component' && row.type !== 'pcb_smtpad'
    )
    for (const row of rows) {
        if (row.type === 'cad_component') delete row.pcb_component_id
    }
    rows.find((row) => row.type === 'source_component').populated = false
    const scene = PcbScene3dCircuitJsonAdapter.build(rows)
    assert.deepEqual(
        scene.externalPlacements.map((item) => item.externalModel.name),
        ['right.step']
    )
})
