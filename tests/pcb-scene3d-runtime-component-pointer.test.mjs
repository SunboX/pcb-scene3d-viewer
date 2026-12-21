import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dComponentPicker } from '../src/PcbScene3dComponentPicker.mjs'
import { PcbScene3dComponentPointer } from '../src/PcbScene3dComponentPointer.mjs'
import {
    createRuntimeHarness,
    getLastCreatedRenderer
} from './support/PcbScene3dRuntimeDeferredModelsHarness.mjs'

test('PcbScene3dRuntime points over a component and looks again after each render', async (t) => {
    let hit = { designator: 'U1' }
    const views = []
    t.mock.method(
        PcbScene3dComponentPicker.prototype,
        'pick',
        (_position, view) => {
            views.push(view)
            return hit
        }
    )
    const frames = []
    const harness = createRuntimeHarness({
        requestAnimationFrame: (callback) => frames.push(callback)
    })
    const runFrames = () => frames.splice(0).forEach((frame) => frame())
    const isPointing = () => classes.has(PcbScene3dComponentPointer.HOVER_CLASS)
    const classes = new Set()

    try {
        while (!getLastCreatedRenderer()?.renderCount) {
            await new Promise((resolve) => setImmediate(resolve))
        }
        const canvas = getLastCreatedRenderer().domElement
        canvas.classList = {
            toggle: (name, enabled) =>
                enabled ? classes.add(name) : classes.delete(name)
        }

        canvas.dispatchEvent('pointermove', { clientX: 5, clientY: 5 })
        runFrames()
        assert.equal(isPointing(), true)
        assert.equal(views[0].domElement, canvas)
        assert.ok(views[0].boardGroup)
        assert.equal(views[0].componentGroups.filter(Boolean).length, 3)

        // The pointer rests while the component below it is switched off.
        hit = null
        harness.runtime.setToggle('external-models', false)
        runFrames()
        assert.equal(isPointing(), false)
    } finally {
        harness.restore()
    }
})
