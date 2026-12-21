import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dSelectionIndexBuilder } from '../src/PcbScene3dSelectionIndexBuilder.mjs'
import { PcbScene3dSelectionInspectorRenderer } from '../src/PcbScene3dSelectionInspectorRenderer.mjs'
import { PcbScene3dText } from '../src/PcbScene3dText.mjs'

/**
 * Builds a one-component CircuitJSON board.
 * @param {object | null} sourceFields Source component fields, or null for a
 * board without a source component.
 * @returns {object[]} CircuitJSON elements.
 */
function createBoard(sourceFields) {
    return [
        {
            type: 'pcb_board',
            pcb_board_id: 'board_1',
            center: { x: 10, y: 5 },
            width: 20,
            height: 10,
            thickness: 1.6
        },
        ...(sourceFields
            ? [
                  {
                      type: 'source_component',
                      source_component_id: 'source_1',
                      name: 'X1',
                      ...sourceFields
                  }
              ]
            : []),
        {
            type: 'pcb_component',
            pcb_component_id: 'pcb_1',
            source_component_id: 'source_1',
            center: { x: 6, y: 4 },
            layer: 'top',
            rotation: 0,
            width: 2,
            height: 1
        }
    ]
}

/**
 * Renders the inspector for the only component of one board.
 * @param {object | null} sourceFields Source component fields.
 * @returns {{ component: object, labels: string[], markup: string }}
 */
function inspect(sourceFields) {
    const scene = PcbScene3dCircuitJsonAdapter.build(createBoard(sourceFields))
    const component = scene.components[0]
    const markup = PcbScene3dSelectionInspectorRenderer.renderSelected({
        designator: component.designator,
        selection: { sourceType: 'fallback-body' },
        selectionEntry: PcbScene3dSelectionIndexBuilder.build(scene).get(
            component.designator
        ),
        adjustment: {
            scale: { x: 1, y: 1, z: 1 },
            rotationDeg: { x: 0, y: 0, z: 0 },
            offsetMil: { x: 0, y: 0, z: 0 }
        },
        includeControls: false,
        translate: (key) => PcbScene3dText.fallback(key)
    })

    return {
        component,
        labels: [...markup.matchAll(/<dt>(.*?)<\/dt>/g)].map(
            ([, label]) => label
        ),
        markup
    }
}

test('inspector shows the component value directly below the designator', () => {
    const { component, labels, markup } = inspect({
        ftype: 'simple_capacitor',
        capacitance: '100n',
        display_value: '100n'
    })

    assert.equal(component.value, '100n')
    assert.deepEqual(labels.slice(0, 3), ['Designator', 'Value', 'Picked'])
    assert.match(markup, /<dt>Value<\/dt><dd>100n<\/dd>/)
})

test('component value prefers authored labels over electrical fields', () => {
    const cases = [
        [{ resistance: '10k' }, '10k'],
        [{ resistance: 4700, display_resistance: '4k7' }, '4k7'],
        [{ capacitance: 1e-7, display_capacitance: '100nF' }, '100nF'],
        [{ inductance: 1e-5, display_inductance: '10uH' }, '10uH'],
        [{ display_value: '  ', frequency: '16MHz' }, '16MHz'],
        [{ resistance: 0 }, '0']
    ]

    for (const [fields, expected] of cases) {
        assert.equal(inspect(fields).component.value, expected)
    }
})

test('inspector leaves the value out when the source has none', () => {
    for (const fields of [null, { ftype: 'simple_chip', display_value: '' }]) {
        const { component, labels } = inspect(fields)

        assert.equal(component.value, '')
        assert.equal(labels.includes('Value'), false)
    }
})

test('inspector escapes markup in component values', () => {
    const { markup } = inspect({ display_value: '<b>1k</b> & "x"' })

    assert.equal(markup.includes('<b>'), false)
    assert.match(markup, /<dd>&lt;b&gt;1k&lt;\/b&gt; &amp;/)
})
