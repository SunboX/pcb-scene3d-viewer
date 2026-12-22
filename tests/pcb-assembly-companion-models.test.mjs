import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbAssemblyGeometryBuildProgress } from '../src/PcbAssemblyGeometryBuildProgress.mjs'
import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { AssemblyExportFixtures as Fixtures } from './helpers/AssemblyExportFixtures.mjs'

/**
 * Builds a component row that names its model itself.
 * @param {object} [fields] Further fields of the row.
 * @returns {object}
 */
function row(fields = {}) {
    return {
        designator: 'U1',
        mountSide: 'top',
        rotationDeg: 0,
        positionMil: { x: 300, y: 100, z: 60 },
        body: { sizeMil: { width: 300, depth: 100, height: 60 } },
        modelTransform: Fixtures.wedgeTransform(),
        externalModel: Fixtures.wedgeModel(),
        ...fields
    }
}

test('the assembly holds models that only a component row names', async () => {
    for (const mountSide of ['top', 'bottom']) {
        for (const rotationDeg of [0, 90, 30]) {
            const z = mountSide === 'top' ? 60 : -60
            const scene = Fixtures.scene({
                components: [
                    row({
                        mountSide,
                        rotationDeg,
                        positionMil: { x: 300, y: 100, z }
                    })
                ]
            })
            const { meshes, diagnostics } = await Fixtures.export(scene)
            const models = meshes.filter((mesh) =>
                /^component-U1/u.test(mesh.name)
            )

            assert.equal(models.length, 1)
            assert.ok(Fixtures.volume(models[0]) > 0)
            assert.deepEqual(
                Fixtures.distinct(models[0].vertices),
                Fixtures.distinct(await Fixtures.shownVertices(scene)),
                `${mountSide} ${rotationDeg}`
            )
            assert.equal(
                diagnostics.some(({ code }) => /missing|failed/u.test(code)),
                false
            )
        }
    }
})

test('a companion model turns with its row and stands on the board', async () => {
    const { meshes } = await Fixtures.export(
        Fixtures.scene({ components: [row({ rotationDeg: 90 })] })
    )
    const { vertices } = meshes.find(({ name }) => name === 'component-U1')
    const heights = vertices.map((vertex) => vertex[2])

    // Rows count y down and turn from x towards y, so 90 degrees point down.
    assert.ok(Fixtures.distinct(vertices).some((v) => /^300 -400 /u.test(v)))
    assert.ok(Math.min(...heights) >= 30)
    assert.ok(Math.min(...heights) < 35)
})

test('an explicit placement takes the place of the model of its row', async () => {
    const { rotationDeg, modelTransform, externalModel } = row()
    const { meshes } = await Fixtures.export(
        Fixtures.scene({
            components: [row()],
            externalPlacements: [
                {
                    designator: 'U1',
                    mountSide: 'top',
                    rotationDeg,
                    positionMil: { x: -300, y: 0, z: 30 },
                    modelTransform,
                    externalModel
                }
            ]
        })
    )
    const models = meshes.filter(({ name }) => /^component-U1/u.test(name))

    assert.equal(models.length, 1)
    assert.equal(Math.min(...models[0].vertices.map((v) => v[0])), -300)
})

test('companion models count in the progress and report their failures', async () => {
    const events = []
    const scene = Fixtures.scene({
        components: [row(), row({ designator: 'U2' })]
    })
    const { diagnostics } = await PcbAssemblyGeometryBuilder.build(scene, {
        modelMeshLoader: async () => {
            throw new Error('made-up failure')
        },
        progress: PcbAssemblyGeometryBuildProgress.create(scene, (event) =>
            events.push(event)
        )
    })
    const models = events.filter(({ stage }) => stage === 'models')

    assert.deepEqual(
        models.map(({ completed, total }) => [completed, total]),
        [
            [1, 2],
            [2, 2]
        ]
    )
    assert.ok(events.every(({ value }) => value <= 100))
    for (const designator of ['U1', 'U2']) {
        assert.ok(
            diagnostics.some(({ message }) => message.includes(designator))
        )
    }
})

test('exports without models leave companion models out', async () => {
    const { meshes } = await PcbAssemblyGeometryBuilder.build(
        Fixtures.scene({ components: [row()] }),
        {
            includeModels: false,
            modelMeshLoader: async () => {
                throw new Error('must not load')
            }
        }
    )

    assert.equal(
        meshes.some(({ name }) => name === 'component-U1'),
        false
    )
})
