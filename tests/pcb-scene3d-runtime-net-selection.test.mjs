import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dController } from '../src/PcbScene3dController.mjs'
import { PcbScene3dNetHighlight } from '../src/PcbScene3dNetHighlight.mjs'
import {
    createDeferred,
    createRuntimeHarness,
    createSceneDescription,
    getLastCreatedRenderer,
    waitForCondition
} from './support/PcbScene3dRuntimeDeferredModelsHarness.mjs'

test('The controller sends only the latest net after scene preparation', async (t) => {
    const prepared = createDeferred()
    const selections = []
    const controller = new PcbScene3dController(
        {},
        {},
        {
            scenePrepClient: {
                prepareScene: async () => {
                    await prepared.promise
                    return createSceneDescription()
                }
            },
            createRuntime: () => ({
                setSelectedNet: (name) => selections.push(name)
            })
        }
    )
    t.after(() => controller.dispose())
    controller.setSelectedNet('SIGNAL_A')
    controller.setSelectedNet('SIGNAL_B')
    assert.deepEqual(selections, [])
    prepared.resolve()
    await waitForCondition(() => selections.length, 'net after mount')
    assert.deepEqual(selections, ['SIGNAL_B'])
    controller.setSelectedNet('SIGNAL_A')
    controller.setSelectedNet('')
    assert.deepEqual(selections, ['SIGNAL_B', 'SIGNAL_A', ''])
})

test('A custom runtime without net highlighting still accepts scene selection updates', (t) => {
    const controller = new PcbScene3dController(
        {},
        {},
        {
            sceneDescription: createSceneDescription(),
            createRuntime: () => ({})
        }
    )
    t.after(() => controller.dispose())
    assert.doesNotThrow(() => controller.setSelectedNet('SIGNAL_A'))
    assert.doesNotThrow(() => controller.setSelectedNet(''))
})

test('Net changes preserve the current view and follow copper visibility', async (t) => {
    const modules = createDeferred()
    const sceneDescription = createSceneDescription()
    const frames = []
    const disposal = []
    t.mock.method(
        PcbScene3dNetHighlight.prototype,
        'render',
        (three, renderer, camera, root, scene, visible) => {
            frames.push({
                frame: renderer.renderCount,
                camera,
                root,
                scene,
                visible
            })
        }
    )
    t.mock.method(PcbScene3dNetHighlight.prototype, 'dispose', () =>
        disposal.push('highlight')
    )
    const { runtime, restore } = createRuntimeHarness({
        sceneDescription,
        loadRuntimeModules: () => modules.promise
    })
    try {
        runtime.setSelectedNet('SIGNAL_A')
        assert.equal(frames.length, 0)
        modules.resolve()
        await runtime.whenReady()
        const renderer = getLastCreatedRenderer()
        t.mock.method(renderer, 'dispose', () => disposal.push('renderer'))
        assert.equal(frames[0].frame, 1)
        assert.equal(frames.at(-1).scene, sceneDescription)
        assert.equal(frames.at(-1).visible, true)
        assert.ok(frames.at(-1).root)

        runtime.setPreset('bottom')
        const { camera, frame } = frames.at(-1)
        const position = { ...camera.position }
        runtime.setSelectedNet('SIGNAL_A')
        assert.equal(renderer.renderCount, frame)
        runtime.setSelectedNet('SIGNAL_B')
        assert.equal(frames.at(-1).frame, frame + 1)
        assert.equal(frames.at(-1).camera, camera)
        assert.deepEqual({ ...camera.position }, position)

        runtime.setToggle('copper', false)
        assert.equal(frames.at(-1).visible, false)
        runtime.setToggle('copper', true)
        assert.equal(frames.at(-1).visible, true)
        const beforeClear = renderer.renderCount
        runtime.setSelectedNet('')
        assert.equal(frames.at(-1).frame, beforeClear + 1)
    } finally {
        modules.resolve()
        restore()
    }
    assert.deepEqual(disposal, ['highlight', 'renderer'])
})
