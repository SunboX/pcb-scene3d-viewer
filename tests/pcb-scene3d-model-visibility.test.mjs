import assert from 'node:assert/strict'
import test from 'node:test'
import {
    FakeGroup,
    createRuntimeHarness,
    getLastCreatedRenderer
} from './support/PcbScene3dRuntimeDeferredModelsHarness.mjs'

/** One shared file can supply several independently mounted parts. */
test('a model switch belongs to a loaded placement and survives other visibility changes', async () => {
    const roots = []
    const { runtime, restore } = createRuntimeHarness({
        /** Register two placements and a second component with the same designator. */
        async loadModels({ externalModelsGroup, onPlacementGroup }) {
            for (const componentKey of ['a', 'a', 'b']) {
                const group = new FakeGroup()
                externalModelsGroup.add(group)
                roots.push(group)
                onPlacementGroup(
                    {
                        componentKey,
                        designator: 'X1',
                        source: 'model-search',
                        externalModel: { relativePath: 'pieces/clip.step' }
                    },
                    group
                )
            }
            return []
        }
    })
    try {
        await runtime.whenReady()
        assert.deepEqual(runtime.getComponentModels('a'), [
            { index: 0, name: 'clip.step', hidden: false },
            { index: 1, name: 'clip.step', hidden: false }
        ])
        assert.deepEqual(runtime.getComponentModels('X1'), [])
        runtime.setModelHidden('a', 1, true)
        assert.equal(roots[0].visible, true)
        assert.equal(roots[1].visible, false)
        assert.equal(roots[2].visible, true)
        const count = getLastCreatedRenderer().renderCount
        runtime.setModelHidden('a', 1, true)
        runtime.setModelHidden('a', -1, false)
        runtime.setModelHidden('a', 2, true)
        runtime.setModelHidden('a', 0.5, true)
        runtime.setModelHidden('missing', 0, true)
        assert.equal(getLastCreatedRenderer().renderCount, count)

        runtime.setToggle('copper', false)
        assert.equal(roots[1].visible, false)
        runtime.setToggle('model-search-models', false)
        assert.equal(roots[0].visible, false)
        runtime.setToggle('model-search-models', true)
        assert.equal(roots[0].visible, true)
        assert.equal(roots[1].visible, false)
        runtime.setSelectedDesignator('b')
        runtime.setSelectedDesignator('a')
        runtime.setComponentHidden('a', true)
        runtime.setToggle('copper', true)
        assert.equal(roots[0].visible, false)
        assert.equal(runtime.getComponentModels('a')[0].hidden, false)
        runtime.setComponentHidden('a', false)
        assert.equal(roots[0].visible, true)
        assert.equal(roots[1].visible, false)
        runtime.setModelHidden('a', 1, false)
        assert.equal(roots[1].visible, true)
        assert.equal(runtime.getComponentModels('a')[1].hidden, false)
    } finally {
        restore()
    }
})
