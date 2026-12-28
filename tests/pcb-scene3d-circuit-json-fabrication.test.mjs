import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbAssemblyComponentMeshBuilder } from '../src/PcbAssemblyComponentMeshBuilder.mjs'
import { PcbScene3dCircuitJsonAdapter as Adapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'

/** A connector whose local origin is at one end. */
function rows() {
    return [
        {
            type: 'pcb_board',
            pcb_board_id: 'b',
            center: { x: 10, y: 15 },
            width: 20,
            height: 30,
            thickness: 0.8
        },
        {
            type: 'source_component',
            source_component_id: 's',
            name: 'J1',
            ftype: 'simple_chip'
        },
        {
            type: 'pcb_component',
            pcb_component_id: 'p',
            source_component_id: 's',
            center: { x: 8, y: 14 },
            layer: 'bottom',
            rotation: 90,
            width: 0,
            height: 0,
            fabrication_body: {
                center: { x: 10, y: 14 },
                size: { x: 2, y: 6, z: 0.9 },
                family: 'header',
                pin_grid: { rows: 1, count: 3, pitch: 2 }
            }
        },
        {
            type: 'cad_component',
            cad_component_id: 'm',
            source_component_id: 's',
            pcb_component_id: 'p',
            position: { x: 8, y: 14, z: -0.4 },
            model_step_url: 'pins.step'
        }
    ]
}

test('A measured fabrication body follows its own center and size while the CAD placement stays anchored', () => {
    const scene = Adapter.build(Adapter.sceneRows(rows()))
    const { measuredBody, positionMil } = scene.components[0]
    const { body } = measuredBody
    assert.equal(body.family, 'header')
    assert.equal(body.footprintModel.style, 'pin-header')
    assert.equal(body.footprintModel.pinCount, 3)
    assert.ok(Math.abs(body.sizeMil.depth * 0.0254 - 6) < 1e-6)
    assert.ok(Math.abs(measuredBody.positionMil.x) < 1e-6)
    assert.ok(Math.abs(measuredBody.positionMil.z * 0.0254 + 0.85) < 1e-6)
    assert.ok(Math.abs(positionMil.x * 0.0254 + 2) < 1e-6)
    assert.equal(scene.externalPlacements[0].positionMil.x, positionMil.x)
})

test('Unusable drawing measurements revert to ordinary bodies and never expand an unbounded grid', () => {
    const model = rows()
    const { fabrication_body: body } = model[2]
    body.size.x = -1
    assert.equal(Adapter.build(model).components[0].measuredBody, undefined)
    const other = rows()
    other[2].fabrication_body.pin_grid.count = 1e8
    assert.equal(
        Adapter.build(other).components[0].measuredBody.body.footprintModel,
        undefined
    )
})

test('The assembly includes a measured package without a model and leaves out omitted parts', async () => {
    const model = rows().slice(0, 3)
    const scene = Adapter.build(model)
    const result = await PcbAssemblyComponentMeshBuilder.build(scene)
    assert.equal(result.meshes.length, 4)
    const omitted = rows().slice(0, 3)
    omitted[1].do_not_populate = true
    const bare = await PcbAssemblyComponentMeshBuilder.build(
        Adapter.build(omitted)
    )
    assert.equal(bare.meshes.length, 0)
})
