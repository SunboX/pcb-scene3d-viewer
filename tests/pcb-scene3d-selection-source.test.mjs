import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dController } from '../src/PcbScene3dController.mjs'
import { PcbScene3dSelectionInspectorRenderer } from '../src/PcbScene3dSelectionInspectorRenderer.mjs'
import { PcbScene3dSelectionSource } from '../src/PcbScene3dSelectionSource.mjs'
import { PcbScene3dText } from '../src/PcbScene3dText.mjs'

/**
 * Builds a render root of a kind.
 * @param {string} sourceType Kind of the drawn body.
 * @returns {object}
 */
function createRoot(sourceType) {
    return { userData: { scene3dSelection: { designator: 'X1', sourceType } } }
}

/**
 * Mounts a controller with one part that refers to a model.
 * @param {{ whenReady?: () => Promise<void>, getComponentSourceType?: (designator: string) => string }} runtime Runtime methods.
 * @returns {{ controller: PcbScene3dController, select: (selection: object | null) => void, picked: () => string | null, writes: () => number }}
 */
function mountController(runtime) {
    let markup = ''
    let writeCount = 0
    let hooks = null
    const selectionNode = new EventTarget()
    Object.defineProperty(selectionNode, 'innerHTML', {
        set(value) {
            markup = String(value)
            writeCount += 1
        },
        get: () => markup
    })
    const rootNode = {
        querySelectorAll: () => [],
        querySelector: (selector) =>
            selector === '.scene-3d__selection' ? selectionNode : null
    }
    const controller = new PcbScene3dController(
        { closest: () => rootNode },
        { pcb: { boardOutline: {}, components: [] } },
        {
            buildScene: () => ({
                board: {},
                components: [{ designator: 'X1', mountSide: 'top' }],
                externalPlacements: [
                    {
                        designator: 'X1',
                        mountSide: 'top',
                        externalModel: { name: 'part.step', format: 'step' }
                    }
                ],
                detail: {}
            }),
            createRuntime: (_viewport, _scene, runtimeHooks) => {
                hooks = runtimeHooks
                return { dispose() {}, ...runtime }
            }
        }
    )

    return {
        controller,
        select: (selection) => hooks.setSelection(selection),
        picked: () =>
            markup.match(/<dt>Picked<\/dt><dd>([^<]*)<\/dd>/u)?.[1] ?? null,
        writes: () => writeCount
    }
}

test('A loaded model counts before a body of the file and a simple body', () => {
    const roots = ['component', 'static-body', 'external-model'].map(createRoot)

    assert.equal(PcbScene3dSelectionSource.resolve(roots), 'external-model')
    assert.equal(
        PcbScene3dSelectionSource.resolve(new Set(roots.slice(0, 2))),
        'static-body'
    )
    assert.equal(
        PcbScene3dSelectionSource.resolve(roots.slice(0, 1)),
        'component'
    )
    assert.equal(PcbScene3dSelectionSource.resolve(undefined), '')
    assert.equal(PcbScene3dSelectionSource.resolve([{ userData: {} }]), '')
})

test('The inspector names the body that was picked', () => {
    const { controller, select, picked } = mountController({})

    select({ designator: 'X1', sourceType: 'component' })
    assert.equal(picked(), 'Fallback body')
    select({ designator: 'X1', sourceType: 'external-model' })
    assert.equal(picked(), 'External model')

    controller.dispose()
})

test('A part chosen from a list names its model only when that was loaded', async () => {
    for (const [drawnType, text] of [
        ['external-model', 'External model'],
        ['component', 'Fallback body'],
        ['', null]
    ]) {
        let finish = null
        const ready = new Promise((resolve) => {
            finish = resolve
        })
        const { controller, picked, writes } = mountController({
            whenReady: () => ready,
            getComponentSourceType: () => drawnType
        })

        // While the models load, the part counts as the one it refers to.
        controller.setSelectedComponent('X1')
        assert.equal(picked(), 'External model')
        const writesBefore = writes()

        finish()
        await new Promise((resolve) => setTimeout(resolve, 0))
        assert.equal(picked(), text)
        // Nothing is written again when the inspector was right before.
        assert.equal(
            writes() - writesBefore,
            drawnType === 'external-model' ? 0 : 1
        )

        controller.dispose()
    }
})

test('The inspector falls back to the description of a part without a pick', () => {
    const translate = (key) => PcbScene3dText.fallback(key)
    const adjustment = {
        scale: { x: 1, y: 1, z: 1 },
        rotationDeg: { x: 0, y: 0, z: 0 },
        offsetMil: { x: 0, y: 0, z: 0 }
    }
    const component = { designator: 'X1' }
    for (const [entry, text] of [
        [{ externalPlacement: {} }, 'External model'],
        [{ staticBodyPlacement: {} }, 'Static body'],
        [{}, 'Fallback body']
    ]) {
        const markup = PcbScene3dSelectionInspectorRenderer.renderSelected({
            designator: 'X1',
            selection: null,
            selectionEntry: { component, externalPlacement: null, ...entry },
            adjustment,
            translate
        })
        assert.ok(markup.includes(`<dd>${text}</dd>`), text)
    }
})
