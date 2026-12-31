import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dReplacedControl } from '../src/PcbScene3dReplacedControl.mjs'
import { PcbScene3dSelectionVisibilityBinder } from '../src/PcbScene3dSelectionVisibilityBinder.mjs'

/**
 * Creates a panel with one button that every rendering replaces.
 * @param {string} attribute Attribute of the button.
 * @returns {{ page: any, panel: any, render: () => void, press: () => void }}
 */
function createPanel(attribute) {
    const body = {}
    const page = { body, activeElement: body }
    const listeners = []
    let button = null
    const panel = {
        contains: (node) => node === button,
        querySelector: (selector) =>
            selector === '[' + attribute + ']' ? button : null,
        addEventListener: (_type, listener) => listeners.push(listener)
    }
    const render = () => {
        if (page.activeElement === button) page.activeElement = body
        button = {
            ownerDocument: page,
            focusOptions: null,
            matches: () => true,
            closest: (selector) =>
                selector === '[' + attribute + ']' ? button : null,
            getAttribute: (name) => (name === attribute ? 'U1' : null),
            focus(options) {
                this.focusOptions = options
                page.activeElement = this
            }
        }
    }
    render()
    return {
        page,
        panel,
        render,
        press: () =>
            listeners.forEach((listener) =>
                listener({ target: button, currentTarget: panel })
            )
    }
}

/**
 * Verifies a used control hands its focus to its successor.
 */
test('PcbScene3dReplacedControl focuses the successor of a used control', () => {
    const { page, panel, render } = createPanel('data-reset')
    const control = panel.querySelector('[data-reset]')
    control.focus()
    PcbScene3dReplacedControl.use({
        control,
        container: panel,
        selector: '[data-reset]',
        action: render
    })

    assert.notEqual(page.activeElement, control)
    assert.equal(page.activeElement, panel.querySelector('[data-reset]'))
    assert.deepEqual(page.activeElement.focusOptions, {
        preventScroll: true,
        focusVisible: true
    })
})

/**
 * Verifies the focus is only moved when the used control had it and is gone.
 */
test('PcbScene3dReplacedControl leaves other focus alone', () => {
    const { page, panel, render } = createPanel('data-reset')
    const control = panel.querySelector('[data-reset]')
    const options = {
        control,
        container: panel,
        selector: '[data-reset]'
    }
    PcbScene3dReplacedControl.use({ ...options, action: render })
    assert.equal(page.activeElement, page.body)

    const next = panel.querySelector('[data-reset]')
    next.focus()
    next.focusOptions = null
    PcbScene3dReplacedControl.use({
        ...options,
        control: next,
        action: () => {}
    })
    assert.equal(page.activeElement, next)
    assert.equal(next.focusOptions, null)

    let actions = 0
    PcbScene3dReplacedControl.use({
        control: null,
        container: null,
        selector: '[data-reset]',
        action: () => (actions += 1)
    })
    assert.equal(actions, 1)
})

/**
 * Verifies hiding a part by keyboard keeps the focus on the button that shows
 * it again.
 */
test('hiding a part keeps the focus on its button', () => {
    const { page, panel, render, press } = createPanel(
        'data-scene-3d-component-visibility'
    )
    let hidden = false
    const binder = new PcbScene3dSelectionVisibilityBinder({
        resolveDesignator: () => 'U1',
        resolveHidden: () => hidden,
        setHidden: (_designator, next) => (hidden = next),
        refreshSelection: render
    })
    binder.bindSelectionNode(panel)
    const button = panel.querySelector('[data-scene-3d-component-visibility]')
    button.focus()
    press()

    assert.equal(hidden, true)
    assert.notEqual(page.activeElement, button)
    assert.equal(
        page.activeElement,
        panel.querySelector('[data-scene-3d-component-visibility]')
    )
})

test('the same model eye keeps keyboard focus without moving the panel', () => {
    const attribute = 'data-scene-3d-model-visibility'
    const { page, panel, render, press } = createPanel(attribute)
    const normal = panel.querySelector
    const current = () => normal('[' + attribute + ']')
    const update = () => {
        render()
        current().getAttribute = (name) => (name === attribute ? '0' : null)
    }
    update()
    panel.querySelector = (selector) =>
        selector === '[' + attribute + '="0"]' ? current() : null
    const binder = new PcbScene3dSelectionVisibilityBinder({
        resolveDesignator: () => 'X1',
        resolveModels: () => [
            { index: 0, hidden: false },
            { index: 1, hidden: false }
        ],
        setModelHidden: (key, index, hidden) =>
            assert.deepEqual([key, index, hidden], ['X1', 0, true]),
        refreshSelection: update
    })
    binder.bindSelectionNode(panel)
    const original = current()
    original.focus()
    press()
    assert.notEqual(page.activeElement, original)
    assert.equal(page.activeElement, current())
    assert.deepEqual(page.activeElement.focusOptions, {
        preventScroll: true,
        focusVisible: true
    })
    binder.dispose()
})
