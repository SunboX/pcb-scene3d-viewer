import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'

import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbScene3dBoardMaskOpenings } from '../src/PcbScene3dBoardMaskOpenings.mjs'
import { PcbScene3dCopperDetailGroupBuilder } from '../src/PcbScene3dCopperDetailGroupBuilder.mjs'
import { PcbScene3dRenderModel } from '../src/PcbScene3dRenderModel.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const { coverCount, rectangle } = PolygonFixtures
const MIL = 0.0254
const EXPOSED = 'exposed-copper-in-mask-openings'

/**
 * Builds a made-up board of 20 by 10 mm with covered copper on both faces.
 * @param {object[]} rows Further CircuitJSON rows.
 * @returns {object[]}
 */
function board(rows) {
    return [
        {
            type: 'pcb_board',
            pcb_board_id: 'board',
            center: { x: 10, y: 5 },
            width: 20,
            height: 10,
            thickness: 1.6
        },
        ...['top', 'bottom'].map((layer) => ({
            type: 'pcb_copper_pour',
            pcb_copper_pour_id: 'pour_' + layer,
            layer,
            shape: 'polygon',
            covered_with_solder_mask: true,
            points: rectangle(0.5, 0.5, 19.5, 9.5)
        })),
        ...rows
    ]
}

/**
 * Builds a text in the middle of the board, with letters of 4 mm.
 * @param {string} text Characters.
 * @param {object} [fields] Further fields of the row.
 * @returns {object}
 */
function writing(text, fields = {}) {
    return {
        type: 'pcb_note_text',
        pcb_note_text_id: 'writing',
        layer: 'top',
        source_layer: 'F.Mask',
        text,
        anchor_position: { x: 10, y: 5 },
        anchor_alignment: 'center',
        font_size: 4,
        font_width: 4,
        font_height: 4,
        stroke_width: 0.6,
        is_mirrored_from_top_view: false,
        ...fields
    }
}

/**
 * Tells where the mask of a scene is open.
 * @param {object} detail Scene detail.
 * @param {'top' | 'bottom'} [side] Board face.
 * @returns {(x: number, y: number) => boolean} Takes places in millimeters.
 */
function openingOf(detail, side = 'top') {
    const loops = PcbScene3dBoardMaskOpenings.resolve(detail, side)
    return (x, y) =>
        loops.some(({ points }) =>
            points.reduce((isInside, a, index) => {
                const b = points[(index + 1) % points.length]
                return a.y > y / MIL !== b.y > y / MIL &&
                    x / MIL <
                        ((b.x - a.x) * (y / MIL - a.y)) / (b.y - a.y) + a.x
                    ? !isInside
                    : isInside
            }, false)
        )
}

/**
 * Prepares the detail of a board as the 3D view does.
 * @param {object[]} rows Further CircuitJSON rows.
 * @returns {object}
 */
function detailOf(rows) {
    return PcbScene3dRenderModel.normalize(board(rows)).detail
}

test('letters on a mask layer are openings', () => {
    const detail = detailOf([writing('I')])
    const isOpen = openingOf(detail)
    assert.deepEqual(
        [isOpen(10, 5), isOpen(10, 6.5), isOpen(10, 3.5), isOpen(11, 5)],
        [true, true, true, false]
    )
    assert.equal(openingOf(detail, 'bottom')(10, 5), false)
    assert.equal('maskTexts' in detail, false)
})

test('the inside of a letter stays covered', () => {
    const isOpen = openingOf(detailOf([writing('O')]))
    assert.equal(isOpen(10, 5), false)
    assert.ok([10.8, 11.1, 11.4, 11.7].some((x) => isOpen(x, 5)))
    assert.ok([8.3, 8.6, 8.9, 9.2].some((x) => isOpen(x, 5)))
})

test('texts on the bottom are mirrored as seen from the top', () => {
    const feet = (rows, side) => {
        const isOpen = openingOf(detailOf(rows), side)
        const open = []
        for (let x = 7; x <= 13; x += 0.05) {
            if (isOpen(x, 3.1)) open.push(x)
        }
        assert.ok(open.length > 20)
        // The stem stands at the end of the foot that is open further up.
        return isOpen(open[3], 6) ? 'right' : 'left'
    }
    assert.equal(feet([writing('L')], 'top'), 'right')
    assert.equal(
        feet(
            [
                writing('L', {
                    layer: 'bottom',
                    source_layer: 'B.Mask',
                    is_mirrored_from_top_view: true
                })
            ],
            'bottom'
        ),
        'left'
    )
})

test('hidden and inverted texts and those of other layers open nothing', () => {
    const detail = detailOf([
        writing('I', { is_hidden: true }),
        writing('I', { is_knockout: true }),
        writing('I', { source_layer: 'F.Fab' })
    ])
    assert.equal('maskOpenings' in detail, false)
    assert.equal('maskTexts' in detail, false)
})

test('drawings and texts open the mask together', () => {
    const isOpen = openingOf(
        detailOf([
            {
                type: 'pcb_note_path',
                pcb_note_path_id: 'area',
                layer: 'top',
                source_layer: 'F.Mask',
                fill: true,
                stroke_width: 0,
                route: rectangle(2, 2, 4, 4)
            },
            writing('I')
        ])
    )
    assert.deepEqual(
        [isOpen(3, 3), isOpen(10, 5), isOpen(6, 3)],
        [true, true, false]
    )
})

test('an inverted text with a known area opens the area around its letters', () => {
    const scene = {
        board: { widthMil: 800, heightMil: 400, thicknessMil: 62 },
        detail: {
            maskTexts: [
                {
                    side: 'top',
                    value: 'I',
                    text: 'I',
                    x: 100,
                    y: 300,
                    sizeX: 100,
                    sizeY: 100,
                    thickness: 10,
                    hAlign: 'left',
                    vAlign: 'baseline',
                    rotation: 0,
                    fontType: 1,
                    fontName: 'Arial',
                    isInverted: true,
                    invertedArea: {
                        x: 0,
                        y: -150,
                        width: 200,
                        height: 200,
                        fontSize: 100,
                        lines: [{ text: 'I', x: 95, y: 0, width: 10 }]
                    }
                }
            ]
        }
    }
    const isOpen = openingOf(PcbScene3dRenderModel.normalize(scene).detail)
    const at = (x, y) => isOpen(x * MIL, y * MIL)
    assert.deepEqual(
        [at(120, 200), at(280, 340), at(200, 265), at(90, 200), at(310, 200)],
        [true, true, false, false, false]
    )
    assert.ok(scene.detail.maskTexts, 'the source scene keeps its texts')
})

test('letters that a row states are taken as they are', () => {
    const isOpen = openingOf(
        detailOf([
            writing('I', {
                letter_outlines: [
                    [rectangle(2, 2, 8, 8), rectangle(4, 4, 6, 6)],
                    [rectangle(12, 2, 13, 3)]
                ]
            })
        ])
    )
    assert.deepEqual(
        [isOpen(3, 5), isOpen(5, 5), isOpen(12.5, 2.5), isOpen(10, 5)],
        [true, false, true, false]
    )
})

test('the same outline text on the copper is bare as a whole', () => {
    const text = {
        side: 'top',
        value: 'MADE',
        text: 'MADE',
        x: 100,
        y: 200,
        sizeX: 60,
        sizeY: 60,
        thickness: 8,
        hAlign: 'left',
        vAlign: 'baseline',
        rotation: 0,
        fontType: 1,
        fontName: 'Arial'
    }
    const normalized = (copper) =>
        PcbScene3dRenderModel.normalize({
            sourceFormat: 'altium',
            board: { widthMil: 800, heightMil: 400, thicknessMil: 62 },
            detail: {
                copperTexts: [{ ...text, ...copper }],
                maskTexts: [text]
            }
        }).detail

    const same = normalized({ rotation: 360 })
    assert.equal(same.copperTexts[0].solderMaskOpening, true)
    assert.equal(same.maskOpenings.length, 0)
    for (const other of [
        { value: 'OTHER' },
        { side: 'bottom' },
        { x: 110 },
        { sizeY: 80 },
        { rotation: 90 },
        { fontName: 'Tahoma' }
    ]) {
        const { copperTexts, maskOpenings } = normalized(other)
        assert.equal('solderMaskOpening' in copperTexts[0], false)
        assert.ok(maskOpenings.length > 0)
    }
})

test('copper below a letter is bare in the 3D view and in exports', async () => {
    const rows = board([writing('I')])
    const scene = PcbScene3dRenderModel.normalize(rows)
    const { position } = PcbScene3dCopperDetailGroupBuilder.build(
        THREE,
        scene,
        32,
        (x, y) => ({ x, y })
    ).getObjectByName(EXPOSED).geometry.attributes
    const count = (x, y) => coverCount(position.array, x / MIL, y / MIL)
    assert.deepEqual([count(10.05, 5.1), count(11, 5.1)], [1, 0])

    const { meshes } = await PcbAssemblyGeometryBuilder.build(scene)
    const bare = meshes.filter(({ name }) => /^copper-top-bare/.test(name))
    assert.ok(bare.length > 0)
    const middle = scene.board.centerX ?? 10 / MIL
    for (const { vertices } of bare) {
        for (const [x] of vertices) {
            const distance = Math.min(Math.abs(x), Math.abs(x - middle))
            assert.ok(distance < 0.31 / MIL, 'bare copper beside the letter')
        }
    }
})
