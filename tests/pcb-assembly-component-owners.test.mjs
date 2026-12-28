import assert from 'node:assert/strict'
import test from 'node:test'
import {
    PcbAssemblyGeometryBuilder,
    PcbAssemblyMeshUtils
} from '../src/scene3d.mjs'

/** Make coincident components whose visible designators are identical. */
function part(componentKey, componentIndex) {
    return {
        designator: 'R1',
        componentKey,
        componentIndex,
        positionMil: { x: 0, y: 0, z: 40 },
        body: {
            family: 'chip',
            footprintModel: { style: 'passive-chip' },
            sizeMil: { width: 60, depth: 30, height: 20 }
        }
    }
}

test('assembly pieces keep their component identity across model, solid and placeholder paths', async () => {
    const body = part('R1', 42)
    const solid = part('R1#2', 17)
    const external = part('R1#3', 0)
    const model = { name: 'part.step' }
    const companion = { ...part('R1#4', 9), externalModel: model }
    const scene = {
        board: { widthMil: 400, heightMil: 300, thicknessMil: 60 },
        components: [companion, solid, body, external],
        staticBodyPlacements: [
            {
                ...solid,
                geometry: { kind: 'cylinder', radiusMil: 10, heightMil: 20 }
            }
        ],
        externalPlacements: [{ ...external, externalModel: model }]
    }
    const shared = PcbAssemblyMeshUtils.box('body', {
        width: 50,
        depth: 30,
        height: 10
    })
    const { meshes } = await PcbAssemblyGeometryBuilder.build(scene, {
        modelMeshLoader: () => [shared, shared]
    })
    const owner = PcbAssemblyGeometryBuilder.componentResolver(scene)
    const pieces = meshes.filter((mesh) => mesh.name.startsWith('component-'))
    assert.equal(pieces.length, 8)
    for (const [part, count] of [
        [body, 3],
        [solid, 1],
        [external, 2],
        [companion, 2]
    ]) {
        const placed = pieces.filter((mesh) => owner(mesh) === part)
        assert.equal(placed.length, count)
        for (const mesh of placed) {
            assert.equal(mesh.componentKey, part.componentKey)
            assert.equal(mesh.componentIndex, part.componentIndex)
            assert.match(mesh.name, /^component-R1-/u)
        }
    }
    assert.equal(shared.componentKey, undefined)
    assert.equal(owner(meshes.find((mesh) => mesh.name === 'board')), undefined)
    assert.equal(owner({ ...pieces[0], componentKey: 'unknown' }), undefined)
})

test('the source index resolves repeated unkeyed references even when body centers coincide', async () => {
    const scene = {
        board: { widthMil: 500, heightMil: 400, thicknessMil: 60 },
        components: [part(undefined, 19), part(undefined, 0)]
    }
    const owner = PcbAssemblyGeometryBuilder.componentResolver(scene)
    const { meshes } = await PcbAssemblyGeometryBuilder.build(scene)
    const bodies = meshes.filter((mesh) => mesh.name === 'component-R1-body')
    assert.equal(bodies.length, 2)
    assert.equal(owner(bodies[1]), scene.components[1])
    assert.equal(owner(bodies[0]), scene.components[0])
    const legacy = { name: bodies[1].name, vertices: bodies[1].vertices }
    assert.equal(owner(legacy), undefined)
})

test('an unsanitized key wins over similar names and an offset model', () => {
    const first = { designator: 'A-B', positionMil: { x: 0, y: 0 } }
    const second = { designator: 'A B', positionMil: { x: 50, y: 0 } }
    const owner = PcbAssemblyGeometryBuilder.componentResolver({
        components: [first, second]
    })
    const mesh = PcbAssemblyMeshUtils.box('component-A-B-body', {
        width: 8,
        depth: 8,
        height: 8
    })
    assert.equal(owner(mesh), first)
    assert.equal(owner({ ...mesh, componentKey: 'A B' }), second)
})
