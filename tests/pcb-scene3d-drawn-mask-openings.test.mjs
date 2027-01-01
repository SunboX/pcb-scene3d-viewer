import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'

import { PcbAssemblyColor } from '../src/PcbAssemblyColor.mjs'
import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbScene3dBoardMaskOpenings } from '../src/PcbScene3dBoardMaskOpenings.mjs'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dCopperDetailGroupBuilder } from '../src/PcbScene3dCopperDetailGroupBuilder.mjs'
import { PcbScene3dRenderModel } from '../src/PcbScene3dRenderModel.mjs'
import { ExportedBoardFixtures } from './helpers/ExportedBoardFixtures.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const { coverCount, rectangle } = PolygonFixtures
const MIL = 0.0254
const COPPER = 'd99e1f'
const EXPOSED = 'exposed-copper-in-mask-openings'
const FILLS = 'mask-covered-copper-fills'

/**
 * Builds a made-up board of 20 by 10 mm whose left half is covered copper.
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
            points: rectangle(0.5, 0.5, 10, 9.5)
        })),
        ...rows
    ]
}

/**
 * Builds a row that draws on a solder mask layer.
 * @param {object} fields Shape fields.
 * @returns {object}
 */
function drawing(fields) {
    return {
        type: 'pcb_note_path',
        pcb_note_path_id: 'drawing',
        layer: 'top',
        source_layer: 'F.Mask',
        stroke_width: 0,
        ...fields
    }
}

/**
 * Closes an outline the way that path rows state it.
 * @param {{ x: number, y: number }[]} ring Outline.
 * @returns {{ x: number, y: number }[]}
 */
function closed(ring) {
    return [...ring, ring[0]]
}

/**
 * Tells where the mask of a board is open.
 * @param {object[]} rows CircuitJSON rows.
 * @param {'top' | 'bottom'} [side] Board face.
 * @returns {(x: number, y: number) => boolean} Takes places in millimeters.
 */
function openingOf(rows, side = 'top') {
    const { detail } = PcbScene3dCircuitJsonAdapter.build(board(rows))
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
 * Exports a board.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {Promise<{ colors: (x: number, y: number, side?: 'top' | 'bottom') => string[], meshes: object[] }>} Colors of the copper at places in millimeters.
 */
async function exported(rows) {
    const scene = PcbScene3dCircuitJsonAdapter.build(board(rows))
    const { meshes } = await PcbAssemblyGeometryBuilder.build(scene)
    const { centerX = 0, centerY = 0 } = scene.board
    return {
        meshes,
        colors: (x, y, side = 'top') =>
            meshes
                .filter(
                    ({ name }) =>
                        name.startsWith('copper-' + side) ||
                        /^via-\d+$/.test(name) ||
                        /^via-\d+-(\w+)$/.exec(name)?.[1] === side
                )
                .filter((mesh) =>
                    ExportedBoardFixtures.coverage([mesh], side)(
                        x / MIL - centerX,
                        // The finder counts Y downwards.
                        centerY - y / MIL
                    )
                )
                .map(({ color }) =>
                    PcbAssemblyColor.toDisplay(color)
                        .map((channel) =>
                            Math.round(channel * 255)
                                .toString(16)
                                .padStart(2, '0')
                        )
                        .join('')
                )
    }
}

test('filled shapes, lines, and frames on a mask layer are openings', () => {
    const area = openingOf([
        drawing({ fill: true, route: closed(rectangle(2, 2, 4, 4)) })
    ])
    assert.deepEqual(
        [area(3, 3), area(1.9, 3), area(4.1, 3)],
        [true, false, false]
    )

    const line = openingOf([
        drawing({
            stroke_width: 1,
            route: [
                { x: 2, y: 5 },
                { x: 6, y: 5 },
                { x: 6, y: 8 }
            ]
        })
    ])
    assert.deepEqual(
        [line(4, 5.4), line(1.6, 5), line(6.3, 7), line(4, 7), line(4, 5.6)],
        [true, true, true, false, false]
    )

    const frame = openingOf([
        drawing({
            stroke_width: 0.4,
            route: closed(PolygonFixtures.circle(5, 5, 2, 32))
        })
    ])
    assert.deepEqual(
        [frame(7, 5), frame(3, 5), frame(5, 7), frame(5, 5), frame(5, 6.5)],
        [true, true, true, false, false]
    )
})

test('the line around a filled shape widens its opening', () => {
    const isOpen = openingOf([
        drawing({
            fill: true,
            stroke_width: 0.4,
            route: closed(rectangle(2, 2, 4, 4))
        })
    ])
    assert.deepEqual(
        [isOpen(1.85, 3), isOpen(1.75, 3), isOpen(3, 4.15)],
        [true, false, true]
    )
})

test('a hole that hangs on the outline by a cut stays covered', () => {
    const isOpen = openingOf([
        drawing({
            fill: true,
            route: closed(
                PolygonFixtures.ring(
                    ...[2, 2, 8, 2, 8, 8, 2, 8, 2, 4],
                    ...[4, 4, 4, 6, 6, 6, 6, 4, 4, 4, 2, 4]
                )
            )
        })
    ])
    assert.deepEqual(
        [isOpen(3, 3), isOpen(7, 5), isOpen(3, 5), isOpen(5, 5)],
        [true, true, true, false]
    )
})

test('rectangles state their turn and their round corners', () => {
    const isOpen = openingOf([
        drawing({
            type: 'pcb_fabrication_note_rect',
            is_filled: true,
            center: { x: 5, y: 5 },
            width: 4,
            height: 1,
            corner_radius: 0.5,
            ccw_rotation: 90
        })
    ])
    assert.deepEqual(
        [isOpen(5, 6.8), isOpen(6, 5), isOpen(5.45, 6.95)],
        [true, false, false]
    )
})

test('an opening belongs to the face of its layer', () => {
    const rows = [
        drawing({
            layer: 'bottom',
            source_layer: 'B.Mask',
            fill: true,
            route: closed(rectangle(2, 2, 4, 4))
        })
    ]
    assert.equal(openingOf(rows)(3, 3), false)
    assert.equal(openingOf(rows, 'bottom')(3, 3), true)
})

test('shapes on other layers and empty ones open nothing', () => {
    const route = closed(rectangle(2, 2, 4, 4))
    const { detail } = PcbScene3dCircuitJsonAdapter.build(
        board([
            drawing({ source_layer: 'F.Fab', fill: true, route }),
            drawing({ source_layer: 'F.SilkS', fill: true, route }),
            drawing({ route }),
            drawing({ fill: true, route: [] })
        ])
    )
    assert.equal('maskOpenings' in detail, false)
})

test('the 3D view shows bare copper in a drawn opening', () => {
    const scene = PcbScene3dRenderModel.normalize(
        board([drawing({ fill: true, route: closed(rectangle(2, 2, 4, 4)) })])
    )
    const group = PcbScene3dCopperDetailGroupBuilder.build(
        THREE,
        scene,
        32,
        (x, y) => ({ x, y })
    )
    const count = (name, x, y) =>
        coverCount(
            group.getObjectByName(name).geometry.attributes.position.array,
            x / MIL,
            y / MIL
        )
    assert.deepEqual([count(EXPOSED, 3.1, 3), count(EXPOSED, 5, 3)], [1, 0])
    assert.deepEqual([count(FILLS, 3.1, 3), count(FILLS, 5, 3)], [0, 1])
})

test('exports show bare copper in a drawn opening and lose none', async () => {
    const { colors } = await exported([
        drawing({ fill: true, route: closed(rectangle(2, 2, 12, 4)) })
    ])
    assert.deepEqual(colors(3, 3), [COPPER])
    assert.equal(colors(3, 6).length, 1)
    assert.notEqual(colors(3, 6)[0], COPPER)
    assert.notEqual(colors(3, 3, 'bottom')[0], COPPER)
    // There is no copper beside the pour that could show.
    assert.deepEqual(colors(11, 3), [])
})

test('a tented via is bare where a drawn opening holds all of it', async () => {
    const via = (id, x) => ({
        type: 'pcb_via',
        pcb_via_id: id,
        x,
        y: 3,
        outer_diameter: 0.8,
        hole_diameter: 0.3,
        layers: ['top', 'bottom'],
        is_tented: true
    })
    const rows = [
        via('inside', 3),
        via('edge', 4),
        drawing({ fill: true, route: closed(rectangle(2, 2, 4, 4)) })
    ]
    const source = PcbScene3dCircuitJsonAdapter.build(board(rows))
    const { detail } = PcbScene3dRenderModel.normalize(source)
    assert.deepEqual(
        detail.vias.map((entry) => [entry.isTentingTop, entry.isTentingBottom]),
        [
            [false, true],
            [true, true]
        ]
    )
    assert.equal(source.detail.vias[0].isTentingTop, true)

    const { colors } = await exported(rows)
    assert.deepEqual([...new Set(colors(3.3, 3))], [COPPER])
    // The via at the edge keeps its color, and no bare copper shares its place.
    assert.equal(colors(3.75, 3).includes(COPPER), false)
    assert.ok(colors(3.75, 3).length > 0)
})
