import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { DocumentResult } from 'circuitjson-toolkit/parser'
import { PcbScene3dBoardMaterialPalette } from '../src/PcbScene3dBoardMaterialPalette.mjs'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dGeneratedGeometryBuilder } from '../src/PcbScene3dGeneratedGeometryBuilder.mjs'
import { PcbScene3dGeometryTransfer } from '../src/PcbScene3dGeometryTransfer.mjs'

/**
 * @param {string} color A mask token.
 * @param {number} index Position within the board array.
 * @returns {object} A distinct rectangular board.
 */
function board(color, index = 0) {
    return {
        type: 'pcb_board',
        pcb_board_id: 'board_' + index,
        width: 10,
        height: 10,
        thickness: 1.6,
        center: { x: 12 * index, y: 0 },
        solder_mask_color: color
    }
}

/**
 * @param {object} scene Prepared scene.
 * @returns {number[]} Face colors of the actual worker-built substrate meshes.
 */
function renderedColors(scene) {
    const input = PcbScene3dGeneratedGeometryBuilder.workerInput(scene)
    const group = PcbScene3dGeneratedGeometryBuilder.build(
        THREE,
        'board',
        structuredClone(input)
    )
    try {
        const colors = []
        group.traverse((object) => {
            if (object.userData.scene3dBoardFaceMaterial)
                colors.push(object.material[0].color.getHex())
        })
        return colors
    } finally {
        PcbScene3dGeometryTransfer.dispose(group)
    }
}

/** Check that packed zero reaches both the mask and its copper relief. */
test('a black mask survives a canonical document, worker rows and covered copper', () => {
    const model = [
        board('#000000'),
        {
            type: 'pcb_trace',
            pcb_trace_id: 'route',
            route: [
                { route_type: 'wire', x: 1, y: 1, width: 0.2, layer: 'top' },
                { route_type: 'wire', x: 2, y: 1, width: 0.2, layer: 'top' }
            ]
        }
    ]
    const document = DocumentResult.create({
        source: {
            format: 'kicad',
            fileType: 'pcb',
            fileName: 'board.kicad_pcb'
        },
        model: PcbScene3dCircuitJsonAdapter.sceneRows(model)
    })
    const scene = PcbScene3dCircuitJsonAdapter.build(document)
    assert.equal(scene.board.surfaceColor, 0)
    assert.deepEqual(renderedColors(scene), [0])
    const copper = PcbScene3dGeneratedGeometryBuilder.build(
        THREE,
        'copper',
        PcbScene3dGeneratedGeometryBuilder.workerInput(scene)
    )
    try {
        const trace = copper.getObjectByName('mask-covered-copper-tracks')
        assert.equal(trace.material.color.getHex(), 0x131313)
    } finally {
        PcbScene3dGeometryTransfer.dispose(copper)
    }
})

/** Render several boards before and after a temporary view override. */
test('each contour keeps its mask and a view can override all of them', () => {
    const scene = PcbScene3dCircuitJsonAdapter.build(
        ['#17396B', ' Black ', '#0f0', '#123456ff', 'unknown'].map(board)
    )
    assert.equal(scene.board.surfaceColor, 0x17396b)
    assert.deepEqual(
        scene.board.contours.map((contour) => contour.surfaceColor),
        [0x17396b, 0, 0x00ff00, 0x123456, null]
    )
    const view = PcbScene3dBoardMaterialPalette.forView(scene, {
        surfaceColor: 0
    })
    assert.deepEqual(renderedColors(view), [0, 0, 0, 0, 0])
    assert.deepEqual(
        renderedColors(scene),
        [0x14325e, 0, 0x00e000, 0x102e4c, 0x255422]
    )
})

/** Check fallback behavior for invalid color strings. */
test('malformed mask values keep the default instead of parsing a prefix', () => {
    const { board: result } = PcbScene3dCircuitJsonAdapter.build(
        ['#00ff0', '#000000zz', 'constructor', ''].map(board)
    )
    assert.equal(result.surfaceColor, null)
    for (const contour of result.contours)
        assert.equal(contour.surfaceColor, null)
})
