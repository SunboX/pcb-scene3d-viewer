import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbAssemblyModelMeshLoader } from '../src/PcbAssemblyModelMeshLoader.mjs'
import { PcbScene3dStepLoader } from '../src/PcbScene3dStepLoader.mjs'

/** Ways in which the models of two boards can have the same name. */
const SHARED_NAMES = {
    'stream of the board file': {
        origin: 'embedded',
        name: 'body.step',
        sourceStream: 'Models/0'
    },
    'project path': {
        origin: 'session',
        name: 'body.step',
        relativePath: '3d/body.step'
    },
    'source path': {
        name: 'body.step',
        source: { projectRelativePath: '3d/body.step' }
    },
    'row id': { id: 'asset-1', name: 'body.step' },
    'file name': { name: 'body.step' }
}

/**
 * Creates a loader whose importer turns the text of a model into a triangle
 * of that width, and that counts what it reads.
 * @param {object} [options] Loader options.
 * @returns {{ loader: PcbScene3dStepLoader, read: string[] }} Loader, and the texts that were read.
 */
function createCountingLoader(options = {}) {
    const read = []
    const loader = new PcbScene3dStepLoader({
        ...options,
        importerLoader: async () => ({
            ReadStepFile(content) {
                const text = new TextDecoder().decode(content)
                read.push(text)
                const width = Number.parseFloat(text)
                if (!width) return { success: false, error: 'No body.' }
                return {
                    success: true,
                    meshes: [
                        {
                            name: 'body',
                            attributes: {
                                position: {
                                    array: [9, 0, 0, 9 + width, 0, 0, 9, 1, 0]
                                },
                                normal: { array: [] }
                            },
                            index: { array: [0, 1, 2] }
                        }
                    ]
                }
            }
        })
    })
    return { loader, read }
}

/**
 * Returns the width of a loaded model.
 * @param {{ meshPayloads: { positions: ArrayLike<number> }[] }} loaded Loader result.
 * @returns {number}
 */
function widthOf(loaded) {
    const { positions } = loaded.meshPayloads[0]
    return positions[3] - positions[0]
}

test('PcbScene3dStepLoader tells models of one name apart by their content', async () => {
    for (const [name, identity] of Object.entries(SHARED_NAMES)) {
        for (const content of [
            (text) => ({ payloadText: text }),
            (text) => ({ payloadBytes: new TextEncoder().encode(text) }),
            (text) => ({ file: new Blob([text]) })
        ]) {
            const { loader, read } = createCountingLoader()
            const first = { ...identity, format: 'step', ...content('1.0') }
            const second = { ...identity, format: 'step', ...content('3.0') }

            assert.equal(widthOf(await loader.loadModel(first)), 1, name)
            assert.equal(widthOf(await loader.loadModel(second)), 3, name)
            assert.equal(widthOf(await loader.loadModel(first)), 1, name)
            assert.deepEqual(read, ['1.0', '3.0'], name)
        }
    }
})

test('PcbScene3dStepLoader reads one content once, whatever it is called', async () => {
    const { loader, read } = createCountingLoader()
    const file = new Blob(['5.0'])

    const loaded = await Promise.all([
        loader.loadModel({ name: 'a.step', payloadText: '1.0' }),
        loader.loadModel({ name: 'b.step', payloadText: '1.0' }),
        loader.loadModel({ name: 'c.step', data: new Uint8Array([51, 46]) }),
        loader.loadModel({
            name: 'd.step',
            bytes: Uint8Array.of(51, 46).buffer
        }),
        loader.loadModel({ name: 'e.step', relativePath: 'x/e.step', file }),
        loader.loadModel({ name: 'e.step', relativePath: 'y/e.step', file })
    ])

    assert.deepEqual(read.toSorted(), ['1.0', '3.', '5.0'])
    assert.deepEqual(loaded.map(widthOf), [1, 1, 3, 3, 5, 5])
})

test('PcbScene3dStepLoader reads on after a host has given bytes away', async () => {
    const { loader, read } = createCountingLoader()
    const model = (text, Type) => ({
        name: 'body.step',
        data: new Type(new TextEncoder().encode(text).buffer)
    })

    for (const Type of [Uint8Array, Uint16Array]) {
        const first = model('1.00', Type)
        await loader.loadModel(first)
        structuredClone(first.data, { transfer: [first.data.buffer] })

        const second = await loader.loadModel(model('3.00', Type))
        assert.equal(widthOf(second), 3, Type.name)
        await assert.rejects(loader.loadModel(model('', Type)), /No body/u)
    }

    assert.deepEqual(read, ['1.00', '3.00', '', '1.00', ''])
})

test('PcbScene3dStepLoader keeps a moved and an unmoved model apart', async () => {
    const { loader } = createCountingLoader()
    const model = {
        origin: 'embedded',
        sourceStream: 'Models/0',
        payloadText: '1.0'
    }
    const left = async (change) =>
        (await loader.loadModel({ ...model, ...change })).meshPayloads[0]
            .positions[0]

    assert.equal(await left({}), -0.5)
    assert.equal(await left({ preserveSourceOrigin: true }), 9)
    assert.equal(await left({ origin: 'session' }), 9)
    assert.equal(await left({}), -0.5)
})

test('PcbScene3dStepLoader names the model that it cannot read', async () => {
    const { loader, read } = createCountingLoader()

    const failed = await Promise.allSettled(
        ['first.step', 'second.step'].map((name) =>
            loader.loadModel({ name, payloadText: 'broken' })
        )
    )

    assert.deepEqual(
        failed.map(({ reason }) => reason.message),
        [
            'STEP import failed for first.step: No body.',
            'STEP import failed for second.step: No body.'
        ]
    )
    await assert.rejects(
        loader.loadModel({ name: 'first.step', payloadText: 'broken' }),
        /first\.step/u
    )
    assert.equal(read.length, 2)
})

test('PcbAssemblyModelMeshLoader serves several boards whose models share a name', async () => {
    const { loader: stepLoader, read } = createCountingLoader()
    const loader = new PcbAssemblyModelMeshLoader({ stepLoader })
    const board = (payloadText) =>
        ['U1', 'U2'].map((designator) => ({
            designator,
            externalModel: {
                origin: 'embedded',
                name: 'body.step',
                format: 'step',
                sourceStream: 'Models/0',
                payloadText
            }
        }))
    const widths = []

    for (const placement of [...board('1.0'), ...board('3.0')]) {
        const [mesh] = await loader.loadPlacement(placement)
        const across = mesh.vertices.map(([x]) => x)
        widths.push(Math.round(Math.max(...across) - Math.min(...across)))
    }

    assert.deepEqual(widths, [1000, 1000, 3000, 3000])
    assert.deepEqual(read, ['1.0', '3.0'])
})
