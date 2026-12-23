import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dCopperTextFactory } from '../src/PcbScene3dCopperTextFactory.mjs'

const ANCHOR_MIL = [200, 100]
const TURNS = [0, 30, 90, 180, 250]
// Row type, the field that states mirroring, and further fields of the row.
const KINDS = [
    ['pcb_silkscreen_text', 'is_mirrored', {}],
    ['pcb_copper_text', 'is_mirrored', {}],
    ['pcb_note_text', 'is_mirrored_from_top_view', {}],
    ['pcb_fabrication_note_text', 'is_mirrored', {}]
]

/**
 * Builds the scene of an invented board with one text.
 * @param {string} type Row type of the text.
 * @param {object} fields Fields of the row.
 * @param {string} [software] Program that wrote the rows.
 * @returns {object} The only text of the scene.
 */
function sceneText(type, fields, software) {
    const scene = PcbScene3dCircuitJsonAdapter.build(
        [
            ...(software
                ? [
                      {
                          type: 'source_project_metadata',
                          software_used_string: software
                      }
                  ]
                : []),
            {
                type: 'pcb_board',
                pcb_board_id: 'board_1',
                center: { x: 0, y: 0 },
                width: 40,
                height: 20,
                thickness: 1.6
            },
            {
                type,
                [type + '_id']: 'text_1',
                text: 'FR7',
                font_size: 2,
                anchor_position: { x: 5.08, y: 2.54 },
                anchor_alignment: 'bottom_left',
                ...fields
            }
        ],
        { showPcbNotes: true }
    )
    const texts = [
        ...(scene.detail.silkscreen?.top?.texts || []),
        ...(scene.detail.silkscreen?.bottom?.texts || []),
        ...(scene.detail.copperTexts || [])
    ]
    assert.equal(texts.length, 1, type)
    return texts[0]
}

/**
 * Lists the corners of all strokes of a text around its anchor.
 * @param {object} text Text of a scene.
 * @returns {number[][]}
 */
function strokes(text) {
    return PcbScene3dCopperTextFactory.strokeCutouts(text)
        .flat()
        .map(({ x, y }) => [x - ANCHOR_MIL[0], y - ANCHOR_MIL[1]])
}

/**
 * Measures how far the corners of one drawing are from those of another.
 * @param {number[][]} drawn Corners.
 * @param {number[][]} expected Corners.
 * @returns {number} Largest distance in mils.
 */
function distance(drawn, expected) {
    const oneWay = (from, to) =>
        Math.max(
            ...from.map(([x, y]) =>
                Math.min(...to.map(([u, v]) => Math.hypot(x - u, y - v)))
            )
        )
    return Math.max(oneWay(drawn, expected), oneWay(expected, drawn))
}

for (const [type, field, extra] of KINDS) {
    test(`${type} is mirrored around its anchor and then turned counter-clockwise`, () => {
        const upright = strokes(sceneText(type, { ...extra, layer: 'top' }))

        for (const layer of ['top', 'bottom']) {
            for (const stated of [undefined, false, true]) {
                const isMirrored = stated ?? layer === 'bottom'
                for (const turn of TURNS) {
                    const text = sceneText(type, {
                        ...extra,
                        layer,
                        ccw_rotation: turn,
                        ...(stated === undefined ? {} : { [field]: stated })
                    })
                    const angle = (turn * Math.PI) / 180
                    const expected = upright.map(([x, y]) => {
                        const u = isMirrored ? -x : x
                        return [
                            u * Math.cos(angle) - y * Math.sin(angle),
                            u * Math.sin(angle) + y * Math.cos(angle)
                        ]
                    })
                    const name = [layer, stated, turn].join(' ')
                    assert.equal(text.mirrored, isMirrored, name)
                    assert.ok(distance(strokes(text), expected) < 1, name)
                }
            }
        }
    })
}

test('texts of KiCad boards turn as KiCad does, mirrored or not', () => {
    for (const [type, field, extra] of KINDS) {
        // KiCad draws its glyphs with `y` down, like the rows.
        const upright = strokes(
            sceneText(type, { ...extra, layer: 'top' }, 'KiCad')
        )
        for (const layer of ['top', 'bottom']) {
            for (const isMirrored of [false, true]) {
                for (const turn of TURNS) {
                    // Rows count the bottom as it is seen, `pcbnew` counts
                    // against the clock from the top on both sides.
                    const text = sceneText(
                        type,
                        {
                            ...extra,
                            layer,
                            ccw_rotation:
                                layer === 'bottom' ? (360 - turn) % 360 : turn,
                            [field]: isMirrored
                        },
                        'KiCad'
                    )
                    const angle = (turn * Math.PI) / 180
                    const expected = upright.map(([x, y]) => {
                        const u = isMirrored ? -x : x
                        return [
                            u * Math.cos(angle) + y * Math.sin(angle),
                            -u * Math.sin(angle) + y * Math.cos(angle)
                        ]
                    })
                    assert.ok(
                        distance(strokes(text), expected) < 1,
                        [type, layer, isMirrored, turn].join(' ')
                    )
                }
            }
        }
    }
})

test('texts of KiCad and Altium boards are mirrored as their rows state it', () => {
    for (const software of ['KiCad', 'Altium Designer']) {
        for (const stated of [true, false]) {
            const text = sceneText(
                'pcb_silkscreen_text',
                { layer: 'bottom', is_mirrored: stated, ccw_rotation: 30 },
                software
            )
            assert.equal(text.mirrored, stated, software)
            assert.equal(
                text.rotation,
                software === 'KiCad' && !stated ? -30 : 30,
                software
            )
            assert.equal(text.yAxis, undefined, software)
        }
    }
})

test('texts lie at each of the nine places beside their anchor', () => {
    for (const [type, , extra] of KINDS) {
        for (const vAlign of ['top', 'center', 'bottom']) {
            for (const hAlign of ['left', 'center', 'right']) {
                const place =
                    vAlign === hAlign ? 'center' : `${vAlign}_${hAlign}`
                const text = sceneText(
                    type,
                    { ...extra, layer: 'top', source_anchor_alignment: place },
                    'KiCad'
                )
                assert.deepEqual(
                    [text.vAlign, text.hAlign],
                    [vAlign, hAlign],
                    `${type} ${place}`
                )
            }
        }
    }
})
