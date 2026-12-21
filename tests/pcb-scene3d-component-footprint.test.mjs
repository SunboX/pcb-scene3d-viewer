import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dSelectionInspectorRenderer } from '../src/PcbScene3dSelectionInspectorRenderer.mjs'
import { PcbScene3dText } from '../src/PcbScene3dText.mjs'

/**
 * Builds the scene component of a one-component CircuitJSON board.
 * @param {object} sourceFields Source component fields.
 * @param {object} [pcbFields] PCB component fields.
 * @returns {object} Scene component.
 */
function buildComponent(sourceFields, pcbFields = {}) {
    return PcbScene3dCircuitJsonAdapter.build([
        {
            type: 'pcb_board',
            pcb_board_id: 'board_1',
            center: { x: 10, y: 5 },
            width: 20,
            height: 10,
            thickness: 1.6
        },
        {
            type: 'source_component',
            source_component_id: 'source_1',
            name: 'X1',
            ...sourceFields
        },
        {
            type: 'pcb_component',
            pcb_component_id: 'pcb_1',
            source_component_id: 'source_1',
            center: { x: 6, y: 4 },
            layer: 'top',
            rotation: 0,
            width: 2,
            height: 1,
            ...pcbFields
        }
    ]).components[0]
}

/**
 * Reads the pattern row of the inspector for one scene component.
 * @param {object} component Scene component.
 * @returns {string | null} Row text, or null without a row.
 */
function patternRow(component) {
    const markup = PcbScene3dSelectionInspectorRenderer.renderSelected({
        designator: 'X1',
        selection: { sourceType: 'fallback-body' },
        selectionEntry: { component, externalPlacement: null },
        adjustment: {
            scale: { x: 1, y: 1, z: 1 },
            rotationDeg: { x: 0, y: 0, z: 0 },
            offsetMil: { x: 0, y: 0, z: 0 }
        },
        includeControls: false,
        translate: (key) => PcbScene3dText.fallback(key)
    })

    return markup.match(/<dt>Pattern<\/dt><dd>(.*?)<\/dd>/)?.[1] ?? null
}

test('inspector shows the footprint instead of the part type', () => {
    const component = buildComponent({
        ftype: 'simple_pin_header',
        pin_count: 4,
        gender: 'male',
        footprint: 'Sample:Header_1x04'
    })

    assert.equal(patternRow(component), 'Sample:Header_1x04')
    // Model placement and archive names read the part type from the pattern.
    assert.equal(component.pattern, 'simple_pin_header')
})

test('the placed footprint comes before the one of the source', () => {
    const placed = { kicad_footprint: { footprintName: 'Sample:Placed' } }

    assert.equal(
        patternRow(
            buildComponent(
                { ftype: 'simple_chip', footprint: 'Sample:Source' },
                { metadata: placed }
            )
        ),
        'Sample:Placed'
    )
    assert.equal(
        patternRow(
            buildComponent({ ftype: 'simple_chip', footprint_name: 'SOT-23' })
        ),
        'SOT-23'
    )
})

test('inspector leaves the pattern out when no footprint is known', () => {
    for (const fields of [
        { ftype: 'simple_chip' },
        { ftype: 'simple_chip', footprint: '  ' }
    ]) {
        const component = buildComponent(fields)

        assert.equal(component.footprint, '')
        assert.equal(patternRow(component), null)
    }
})

test('scenes without a footprint field keep showing their pattern', () => {
    assert.equal(patternRow({ designator: 'X1', pattern: 'SOIC-8' }), 'SOIC-8')
})

test('long inspector titles break before the visibility button', async () => {
    const css = await readFile(
        new URL('../src/styles/scene3d.css', import.meta.url),
        'utf8'
    )
    const rule = css.match(/\.scene-3d__selection-title\s*\{([^}]*)\}/)?.[1]

    assert.match(rule, /overflow-wrap:\s*break-word;/)
    assert.match(rule, /hyphens:\s*auto;/)
})
