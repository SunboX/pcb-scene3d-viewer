import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dController } from '../src/PcbScene3dController.mjs'
import { PcbScene3dGeneratedGeometryBuilder } from '../src/PcbScene3dGeneratedGeometryBuilder.mjs'
import { PcbScene3dGeometryTransfer } from '../src/PcbScene3dGeometryTransfer.mjs'

const colors = Object.freeze({
    surfaceColor: 0x18202b,
    edgeColor: 0x936b41,
    coveredTrackColor: 0xd68342,
    coveredFillColor: 0x253444
})

/** @returns {object} A straight trace, an arc and a separate zone on each face. */
function createScene() {
    const layers = [1, 32]
    return {
        sourceFormat: 'kicad',
        board: {
            widthMil: 300,
            heightMil: 200,
            thicknessMil: 62,
            surfaceColor: 0x276933,
            edgeColor: 0xc3b887
        },
        detail: {
            tracks: layers.map((layerId) => ({
                layerId,
                x1: -110,
                y1: 0,
                x2: -60,
                y2: 0,
                width: 8
            })),
            arcs: layers.map((layerId) => ({
                layerId,
                x: 0,
                y: 0,
                radius: 25,
                startAngle: 0,
                endAngle: 180,
                width: 8
            })),
            fills: layers.map((layerId) => ({
                layerId,
                x1: 60,
                y1: -30,
                x2: 110,
                y2: 30
            }))
        }
    }
}

/**
 * Captures the description handed to a runtime without starting WebGL.
 * @param {object} sceneDescription Prepared scene.
 * @param {object} [boardColors] Requested presentation colors.
 * @returns {object} Mounted scene.
 */
function mountedScene(sceneDescription, boardColors) {
    let mounted
    const controller = new PcbScene3dController(
        {},
        {},
        {
            sceneDescription,
            boardColors,
            /** Records the view supplied by the controller. */
            createRuntime(_node, scene) {
                mounted = scene
                return {}
            }
        }
    )
    controller.dispose()
    assert.ok(mounted)
    return mounted
}

/**
 * Read the materials produced from the same data the geometry worker receives.
 * @param {object} scene Prepared scene.
 * @returns {object} Packed RGB for each primitive on both sides.
 */
function copperColors(scene) {
    const input = PcbScene3dGeneratedGeometryBuilder.workerInput(scene)
    const group = PcbScene3dGeneratedGeometryBuilder.build(
        THREE,
        'copper',
        structuredClone(input)
    )
    try {
        group.updateMatrixWorld(true)
        const result = {}
        for (const kind of ['tracks', 'arcs', 'fills']) {
            const meshes = group.getObjectsByProperty(
                'name',
                'mask-covered-copper-' + kind
            )
            assert.equal(meshes.length, 2, kind)
            const faces = {}
            for (const mesh of meshes) {
                const bounds = new THREE.Box3().setFromObject(mesh)
                assert.ok(!bounds.isEmpty())
                const side = bounds.min.z > 0 ? 'top' : 'bottom'
                faces[side] = mesh.material.color.getHex()
            }
            assert.deepEqual(Object.keys(faces).sort(), ['bottom', 'top'], kind)
            result[kind] = faces
        }
        return result
    } finally {
        PcbScene3dGeometryTransfer.dispose(group)
    }
}

test('board colors belong to one view and leave a shared scene unchanged', () => {
    const scene = createScene()
    const original = structuredClone(scene)
    const view = mountedScene(scene, colors)
    assert.deepEqual(view.board, { ...original.board, viewColors: colors })
    assert.deepEqual(view.detail, original.detail)
    assert.deepEqual(scene, original)
    assert.deepEqual(mountedScene(scene), original)
})

test('only packed RGB overrides replace authored colors', () => {
    const scene = createScene()
    const original = structuredClone(scene)
    const view = mountedScene(scene, {
        surfaceColor: -1,
        edgeColor: 0x1000000,
        coveredTrackColor: '12345',
        coveredFillColor: 1.5
    })
    assert.deepEqual(view, original)
    assert.deepEqual(
        mountedScene(scene, {
            surfaceColor: 0,
            edgeColor: 0xffffff,
            coveredTrackColor: NaN,
            coveredFillColor: Infinity
        }).board,
        {
            ...original.board,
            viewColors: { surfaceColor: 0, edgeColor: 0xffffff }
        }
    )
})

test('covered traces and zones keep their own colors on both sides through worker input', () => {
    const scene = createScene()
    const view = mountedScene(scene, colors)
    const tracks = {
        top: colors.coveredTrackColor,
        bottom: colors.coveredTrackColor
    }
    const fills = {
        top: colors.coveredFillColor,
        bottom: colors.coveredFillColor
    }
    assert.deepEqual(copperColors(view), { tracks, arcs: tracks, fills })

    const defaults = copperColors(scene)
    const linesOnly = mountedScene(scene, { coveredTrackColor: 0 })
    const black = { top: 0, bottom: 0 }
    assert.deepEqual(copperColors(linesOnly), {
        ...defaults,
        tracks: black,
        arcs: black
    })
    const zonesOnly = mountedScene(scene, {
        coveredFillColor: colors.coveredFillColor
    })
    assert.deepEqual(copperColors(zonesOnly), { ...defaults, fills })
})

test('geometry ignores invalid covered copper colors in direct scene input', () => {
    const scene = createScene()
    const defaults = copperColors(scene)
    for (const invalid of [-1, 0x1000000, 0.5, '12345']) {
        const board = {
            ...scene.board,
            viewColors: {
                coveredTrackColor: invalid,
                coveredFillColor: invalid
            }
        }
        assert.deepEqual(copperColors({ ...scene, board }), defaults)
    }
})

test('the preview and drilled board use the face and core colors without a line over each contour', () => {
    const scene = createScene()
    scene.board.contours = [
        { surfaceColor: null, edgeColor: null },
        { surfaceColor: 0x112211, edgeColor: 0x663333 }
    ]
    const original = structuredClone(scene)
    const view = mountedScene(scene, {
        surfaceColor: 0x193264,
        edgeColor: colors.edgeColor
    })
    const input = PcbScene3dGeneratedGeometryBuilder.workerInput(view)
    for (const group of [
        PcbScene3dGeneratedGeometryBuilder.buildPlainBoard(THREE, view),
        PcbScene3dGeneratedGeometryBuilder.build(
            THREE,
            'board',
            structuredClone(input)
        )
    ]) {
        try {
            const faces = [],
                edges = []
            group.traverse((object) => {
                assert.ok(!object.isLine)
                if (object.userData.scene3dBoardFaceMaterial) {
                    faces.push(object.material[0].color.getHex())
                    edges.push(object.material[1].color.getHex())
                }
            })
            // The semi-matte face uses the standard 88% substrate shading.
            assert.deepEqual(faces, [0x162c58, 0x162c58])
            assert.deepEqual(edges, [colors.edgeColor, colors.edgeColor])
            assert.deepEqual(scene, original)
        } finally {
            PcbScene3dGeometryTransfer.dispose(group)
        }
    }
})
