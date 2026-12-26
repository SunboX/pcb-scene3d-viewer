import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dModelContacts } from '../src/PcbScene3dModelContacts.mjs'

/** Place two identical designators on different copper lands. */
function sample() {
    const board = {
        type: 'pcb_board',
        pcb_board_id: 'board',
        center: { x: 0, y: 0 },
        width: 10,
        height: 10,
        thickness: 1.6
    }
    const parts = ['a', 'b'].flatMap((id, i) => [
        {
            type: 'source_component',
            source_component_id: 'source_' + id,
            name: 'X1',
            ftype: 'simple_chip'
        },
        {
            type: 'pcb_component',
            source_component_id: 'source_' + id,
            pcb_component_id: id,
            center: { x: i ? 2 : -2, y: 0 },
            layer: 'top',
            width: 1,
            height: 1
        }
    ])
    return [board, ...parts]
}

/** Creates an SMT pad with an optional component link. */
function pad(id, fields = {}) {
    return {
        type: 'pcb_smtpad',
        pcb_smtpad_id: id,
        shape: 'rect',
        layer: 'top',
        x: 2,
        y: 0,
        width: 1,
        height: 1,
        ...fields
    }
}

test('only mapped outer SMT pads and plated holes gain component and terminal identity', () => {
    const rows = [
        ...sample(),
        {
            type: 'pcb_plated_hole',
            pcb_plated_hole_id: 'lead',
            pcb_component_id: 'a',
            pcb_port_id: 'lead_port',
            shape: 'circle',
            x: -2,
            y: 0,
            hole_diameter: 0.6,
            outer_diameter: 1.2,
            layers: ['top', 'bottom']
        },
        pad('internal', { pcb_component_id: 'a', layer: 'inner1' }),
        pad('toe', { pcb_component_id: 'b', port_hints: ['2', 'OUT'] }),
        pad('free'),
        pad('unknown', { pcb_component_id: 'missing' }),
        {
            type: 'pcb_hole',
            pcb_hole_id: 'mount',
            pcb_component_id: 'a',
            x: 3,
            y: 3,
            hole_shape: 'circle',
            hole_diameter: 1
        }
    ]
    const original = structuredClone(rows)
    const { detail, components } = PcbScene3dCircuitJsonAdapter.build(rows)
    assert.deepEqual(rows, original)
    assert.deepEqual(
        components.map((c) => c.componentIndex),
        [0, 1]
    )
    assert.deepEqual(
        detail.pads.map((p) => [p.componentIndex, p.name]),
        [
            [1, '2'],
            [undefined, undefined],
            [undefined, undefined],
            [0, 'lead_port'],
            [undefined, undefined]
        ]
    )
    assert.equal(detail.pads[3].isPlated, true)
})

test('only matching pad, component and face links establish paste when artwork is off', () => {
    const stencil = {
        type: 'pcb_solder_paste',
        pcb_solder_paste_id: 'window',
        pcb_smtpad_id: 'contact',
        layer: 'bottom',
        x: 2,
        y: 0,
        shape: 'rect',
        width: 0.8,
        height: 0.8
    }
    for (const [attributes, expected] of [
        [{}, true],
        [{ pcb_component_id: 'b' }, true],
        [{ pcb_component_id: 'a' }, undefined],
        [{ layer: 'top' }, undefined],
        [{ pcb_smtpad_id: 'other' }, undefined]
    ]) {
        const { detail, components } = PcbScene3dCircuitJsonAdapter.build([
            ...sample(),
            pad('contact', { pcb_component_id: 'b', layer: 'bottom' }),
            { ...stencil, ...attributes }
        ])
        assert.equal(detail.paste, undefined)
        assert.equal(detail.pads[0].hasBottomPasteMaskOpening, expected)
        assert.equal(detail.pads[0].hasTopPasteMaskOpening, undefined)
        assert.equal(components[0].componentIndex, undefined)
    }
})

test('a contact on a linked land follows its own population flag', () => {
    for (const omitted of ['none', 'board', 'source']) {
        const rows = sample()
        if (omitted === 'board') rows[4].do_not_place = true
        if (omitted === 'source') rows[3].do_not_populate = true
        rows.push(pad('contact', { pcb_component_id: 'b', port_hints: ['1'] }))
        const scene = PcbScene3dCircuitJsonAdapter.build(rows)
        const root = new THREE.Group()
        new THREE.Group().add(root)
        const contact = new THREE.Mesh(
            new THREE.BoxGeometry(20, 20, 8),
            new THREE.MeshStandardMaterial()
        )
        contact.position.set(
            scene.detail.pads[0].x,
            0,
            scene.board.thicknessMil / 2 + 4
        )
        root.add(contact)
        const contacts = new PcbScene3dModelContacts(THREE, scene)
        const { designator, componentKey } = scene.components[1]
        const mesh = contacts.apply({ designator, componentKey }, root, true)
        assert.equal(Boolean(mesh), omitted === 'none', omitted)
    }
})
