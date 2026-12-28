import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { ExportedBoardFixtures } from './helpers/ExportedBoardFixtures.mjs'

/**
 * Builds both the exact and the separated bodies of the same board.
 * @param {object} detail Shapes on the two faces and holes.
 * @returns {Promise<{ exact: object, separated: object }>} Meshes by name.
 */
async function compare(detail) {
    const scene = { board: ExportedBoardFixtures.board(), detail, yAxis: 'up' }
    const source = structuredClone(scene)
    const exact = await PcbAssemblyGeometryBuilder.build(scene)
    const separated = await PcbAssemblyGeometryBuilder.build(scene, {
        separateCopperSurfaces: true
    })
    assert.deepEqual(scene, source)
    const byName = ({ meshes }) =>
        Object.fromEntries(meshes.map((mesh) => [mesh.name, mesh]))
    return { exact: byName(exact), separated: byName(separated) }
}

/**
 * Lists distinct measurements in mils, ignoring floating point noise.
 * @param {number[]} values Measurements.
 * @returns {number[]} Sorted values.
 */
function distinct(values) {
    return [...new Set(values.map((v) => Math.round(v * 1000) / 1000))].sort(
        (a, b) => a - b
    )
}

for (const layer of ['top', 'bottom']) {
    test(`copper separation raises only outer faces on the ${layer}`, async () => {
        const fill = { layer, x1: -200, y1: -200, x2: 200, y2: 200 }
        const { exact, separated } = await compare({
            fills: [fill],
            tracks: [{ layer, x1: -100, y1: 0, x2: 100, y2: 0, width: 10 }],
            arcs: [
                {
                    layer,
                    x: 0,
                    y: 0,
                    radius: 100,
                    width: 10,
                    startAngle: 0,
                    sweepAngle: 90
                }
            ],
            copperTexts: [
                {
                    layer,
                    x: -100,
                    y: -100,
                    value: 'L',
                    sizeX: 60,
                    sizeY: 60,
                    thickness: 8
                }
            ],
            pads: [
                {
                    x: 100,
                    y: 0,
                    sizeTopX: 40,
                    sizeTopY: 40,
                    sizeBottomX: 40,
                    sizeBottomY: 40
                }
            ],
            paste: { [layer]: { fills: [fill] } }
        })
        const copper = 'copper-' + layer + '-'
        const sign = layer === 'top' ? 1 : -1
        const depths = (mesh) =>
            distinct(mesh.vertices.map(([, , z]) => sign * z))
        const surfaces = [
            [copper + 'fill-1', 32.2],
            [copper + 'track-1', 32.45],
            [copper + 'arc-1', 32.45],
            [copper + 'text-1', 32.45],
            ['pad-' + layer + '-1', 32.7]
        ]
        for (const name of [
            'board',
            copper + 'fill-1',
            'paste-' + layer + '-fill-1'
        ]) {
            assert.ok(exact[name], name)
            assert.deepEqual(separated[name], exact[name], name)
        }
        for (const [name, outside] of surfaces) {
            assert.deepEqual(depths(exact[name]), [30, 32.2], name)
            assert.deepEqual(depths(separated[name]), [30, outside], name)
        }
    })
}

test('the plating moves towards its own axis while the drill stays exact', async () => {
    const via = { x: 120, y: -90, diameter: 40, holeDiameter: 20 }
    const { exact, separated } = await compare({
        vias: [via, { ...via, x: -120, holeDiameter: 0 }]
    })
    const radii = (mesh) =>
        distinct(
            mesh.vertices.map(([x, y]) => Math.hypot(x - via.x, y - via.y))
        )
    assert.deepEqual(radii(exact['via-1']), [10, 20])
    assert.deepEqual(radii(separated['via-1']), [9.75, 19.75])
    assert.ok(exact['via-2'])
    assert.deepEqual(separated['via-2'], exact['via-2'])
    assert.ok(exact.board)
    assert.deepEqual(separated.board, exact.board)
})

test('Assembly lettering follows the route color of each side and a CAD board stays closed', async () => {
    const scene = {
        board: ExportedBoardFixtures.board(),
        detail: {
            copperTexts: ['top', 'bottom'].map((layer) => ({
                layer,
                x: -100,
                y: -100,
                value: 'L',
                sizeX: 60,
                sizeY: 60,
                thickness: 8
            }))
        }
    }
    const boardColors = {
        surfaceColor: 0,
        edgeColor: 0x00ff00,
        coveredTrackColor: 0xff0000,
        bottomCoveredTrackColor: 0x0000ff
    }
    const build = async (separateBoardEdges) =>
        (
            await PcbAssemblyGeometryBuilder.build(scene, {
                boardColors,
                separateBoardEdges
            })
        ).meshes
    const exact = await build(false)
    const display = await build(true)
    const board = exact.find((m) => m.name === 'board')
    assert.deepEqual(board.color, [0, 0, 0])
    assert.equal(exact.filter((m) => m.name.startsWith('board')).length, 1)
    const edge = display.find((m) => m.name === 'board-edge')
    assert.deepEqual(edge.color, [0, 1, 0])
    assert.equal(
        display.find((m) => m.name === 'board').faces.length +
            edge.faces.length,
        board.faces.length
    )
    for (const meshes of [exact, display]) {
        assert.deepEqual(
            meshes.find((m) => m.name === 'copper-top-text-1').color,
            [1, 0, 0]
        )
        assert.deepEqual(
            meshes.find((m) => m.name === 'copper-bottom-text-2').color,
            [0, 0, 1]
        )
    }
})
