import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dSelectionInspectorRenderer } from '../src/PcbScene3dSelectionInspectorRenderer.mjs'
import { PcbScene3dText } from '../src/PcbScene3dText.mjs'

/**
 * Builds the minimal selected component render options.
 * @param {boolean} hidden Whether the component is hidden.
 * @returns {object}
 */
function buildSelectedOptions(hidden) {
    return {
        designator: 'C8',
        hidden,
        selection: {
            sourceType: 'external-model'
        },
        selectionEntry: {
            component: {
                designator: 'C8',
                mountSide: 'top',
                rotationDeg: 90,
                boardPositionMil: { x: 100, y: 200, z: 0 },
                pattern: 'SMT_C_0402'
            },
            externalPlacement: {
                mountSide: 'top',
                externalModel: {
                    name: 'chip.step',
                    format: 'step'
                }
            }
        },
        adjustment: {
            scale: { x: 1, y: 1, z: 1 },
            rotationDeg: { x: 0, y: 0, z: 0 },
            offsetMil: { x: 0, y: 0, z: 0 }
        },
        includeControls: false,
        translate: (key) => PcbScene3dText.fallback(key)
    }
}

test('PcbScene3dSelectionInspectorRenderer renders selected component hide toggle', () => {
    const visibleMarkup = PcbScene3dSelectionInspectorRenderer.renderSelected(
        buildSelectedOptions(false)
    )

    assert.match(visibleMarkup, /data-scene-3d-component-visibility="C8"/)
    assert.match(visibleMarkup, /aria-label="Hide selected component"/)
    assert.match(visibleMarkup, /aria-pressed="false"/)
    assert.match(visibleMarkup, /scene-3d__selection-eye-icon/)

    const hiddenMarkup = PcbScene3dSelectionInspectorRenderer.renderSelected(
        buildSelectedOptions(true)
    )

    assert.match(hiddenMarkup, /aria-label="Show selected component"/)
    assert.match(hiddenMarkup, /aria-pressed="true"/)
    assert.match(hiddenMarkup, /scene-3d__selection-eye-off-icon/)
})

test('PcbScene3dSelectionInspectorRenderer names the board side in the language of the view', () => {
    const german = {
        'scene3d.mountSide': 'Bestückungsseite',
        'scene3d.top': 'Oberseite',
        'scene3d.bottom': 'Unterseite'
    }
    const options = buildSelectedOptions(false)
    options.translate = (key) => german[key] || PcbScene3dText.fallback(key)

    assert.match(
        PcbScene3dSelectionInspectorRenderer.renderSelected(options),
        /<dt>Bestückungsseite<\/dt><dd>Oberseite<\/dd>/
    )

    options.selectionEntry.externalPlacement.mountSide = 'bottom'
    assert.match(
        PcbScene3dSelectionInspectorRenderer.renderSelected(options),
        /<dt>Bestückungsseite<\/dt><dd>Unterseite<\/dd>/
    )
})

test('PcbScene3dSelectionInspectorRenderer renders selected static body metadata', () => {
    const markup = PcbScene3dSelectionInspectorRenderer.renderSelected({
        designator: 'FAKE_CLIP_ASSEMBLY@-600,0',
        hidden: false,
        selection: {
            sourceType: 'static-body'
        },
        selectionEntry: {
            component: null,
            externalPlacement: null,
            staticBodyPlacement: {
                designator: 'FAKE_CLIP_ASSEMBLY',
                mountSide: 'top',
                rotationDeg: 0,
                positionMil: { x: -600, y: 0, z: 42 },
                bodyPositionMil: { x: 400, y: 500 }
            }
        },
        adjustment: {
            scale: { x: 1, y: 1, z: 1 },
            rotationDeg: { x: 0, y: 0, z: 0 },
            offsetMil: { x: 0, y: 0, z: 0 }
        },
        includeControls: false,
        translate: (key) => PcbScene3dText.fallback(key)
    })

    assert.match(markup, /Static body/)
    assert.match(markup, /<dt>Designator<\/dt><dd>FAKE_CLIP_ASSEMBLY<\/dd>/)
    assert.match(markup, /X -600/)
    assert.match(markup, /X 400/)
})
