import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dBoardMaterialPalette as Palette } from '../src/PcbScene3dBoardMaterialPalette.mjs'
import { PcbScene3dCopperOutlineTextFactory } from '../src/PcbScene3dCopperOutlineTextFactory.mjs'
import { PcbScene3dGeneratedGeometryBuilder } from '../src/PcbScene3dGeneratedGeometryBuilder.mjs'
import { PcbScene3dGeometryTransfer } from '../src/PcbScene3dGeometryTransfer.mjs'
import { PcbScene3dSurfaceStack as Stack } from '../src/PcbScene3dSurfaceStack.mjs'

const TRACK = 0xd68342
const FILL = 0x253444
const LAYERS = [1, 32]

/**
 * Builds a pour on both faces, crossed by a track, an arc and a text.
 * @param {object} [viewColors] Colors that a view asks for.
 * @returns {object} Scene description.
 */
function createScene(viewColors) {
    return {
        sourceFormat: 'kicad',
        board: {
            widthMil: 400,
            heightMil: 300,
            thicknessMil: 62,
            surfaceColor: 0x276933,
            viewColors
        },
        detail: {
            tracks: LAYERS.map((layerId) => ({
                layerId,
                x1: -150,
                y1: -40,
                x2: 150,
                y2: -40,
                width: 10
            })),
            arcs: LAYERS.map((layerId) => ({
                layerId,
                x: 0,
                y: 0,
                radius: 30,
                startAngle: 0,
                endAngle: 180,
                width: 8
            })),
            fills: LAYERS.map((layerId) => ({
                layerId,
                x1: -100,
                y1: -100,
                x2: 100,
                y2: 100
            })),
            copperTexts: ['top', 'bottom'].map((side) => ({
                value: 'I',
                x: 60,
                y: 40,
                sizeX: 40,
                sizeY: 40,
                thickness: 6,
                side
            }))
        }
    }
}

/**
 * Measures the outer faces of the covered copper.
 * @param {object} [viewColors] Colors that a view asks for.
 * @returns {Record<string, number[]>} Heights above the substrate by mesh name, top first.
 */
function heights(viewColors) {
    const group = PcbScene3dGeneratedGeometryBuilder.build(
        THREE,
        'copper',
        structuredClone(
            PcbScene3dGeneratedGeometryBuilder.workerInput(
                createScene(viewColors)
            )
        )
    )
    group.updateMatrixWorld(true)
    const result = {}
    group.traverse((mesh) => {
        const kind = /^mask-covered-copper-(\w+)$/.exec(mesh.name)?.[1]
        if (!kind) return
        const { min, max } = new THREE.Box3().setFromObject(mesh, true)
        const isTop = min.z > 0
        result[kind] ??= []
        result[kind][isTop ? 0 : 1] = (isTop ? max.z : -min.z) - 31
    })
    return result
}

/**
 * Compares two heights, apart from the rounding of 32-bit positions.
 * @param {number} actual Measured height.
 * @param {number} expected Expected height.
 * @param {string} message Failing part.
 * @returns {void}
 */
function assertHeight(actual, expected, message) {
    assert.ok(
        Math.abs(actual - expected) < 1e-4,
        `${message}: ${actual} instead of ${expected}`
    )
}

for (const [name, viewColors] of [
    ['both colors', { coveredTrackColor: TRACK, coveredFillColor: FILL }],
    ['a pour color', { coveredFillColor: FILL }],
    [
        'editable materials of the same color',
        {
            separateCoveredCopper: true,
            coveredTrackColor: FILL,
            coveredFillColor: FILL
        }
    ]
]) {
    test(
        'routes and texts lie on top of pours on both faces with ' + name,
        () => {
            const { fills, ...others } = heights(viewColors)
            assert.deepEqual(Object.keys(others).sort(), [
                'arcs',
                'text',
                'tracks'
            ])
            for (const face of [0, 1]) {
                assertHeight(fills[face], Stack.covered, 'pour')
                for (const [kind, values] of Object.entries(others)) {
                    assertHeight(
                        values[face],
                        Stack.covered + Stack.routeRise,
                        kind
                    )
                }
            }
        }
    )
}

test('routes with a color of their own lie on top of pours in the default color', () => {
    const { fills, tracks, arcs } = heights({ coveredTrackColor: TRACK })
    for (const face of [0, 1]) {
        assertHeight(fills[face], Stack.covered, 'pour')
        assertHeight(tracks[face], Stack.covered + Stack.routeRise, 'track')
        assertHeight(arcs[face], Stack.covered + Stack.routeRise, 'arc')
    }
})

test('covered copper of one color stays in one plane without inner edges', () => {
    const shared = heights()
    for (const values of Object.values(shared))
        for (const value of values) assertHeight(value, Stack.covered, 'copper')

    const { tracks, arcs, fills } = heights({
        coveredTrackColor: FILL,
        coveredFillColor: FILL
    })
    for (const values of [tracks, arcs, fills])
        for (const value of values) assertHeight(value, Stack.covered, 'copper')
})

test('editable face colors can diverge after a worker round trip without rebuilding or tinting parts', () => {
    const source = createScene()
    const initial = {
        separateCoveredCopper: true,
        coveredTrackColor: FILL,
        coveredFillColor: FILL,
        bottomCoveredTrackColor: TRACK,
        bottomCoveredFillColor: TRACK
    }
    const scene = Palette.forView(source, initial)
    assert.equal(source.board.viewColors, undefined)
    const worker = PcbScene3dGeneratedGeometryBuilder.build(
        THREE,
        'copper',
        PcbScene3dGeneratedGeometryBuilder.workerInput(scene)
    )
    const { payload, transferables } =
        PcbScene3dGeometryTransfer.serialize(worker)
    const root = PcbScene3dGeometryTransfer.deserialize(
        THREE,
        structuredClone(payload, { transfer: transferables })
    )
    root.updateMatrixWorld(true)
    const layers = []
    root.traverse((mesh) => {
        if (!mesh.name.startsWith('mask-covered-copper-')) return
        const bottom = new THREE.Box3().setFromObject(mesh, true).max.z < 0
        const color = mesh.material.color
        assert.equal(color.getHex(), bottom ? TRACK : FILL)
        const pour = mesh.name.endsWith('fills')
        mesh.name = ''
        layers.push({ mesh, color, bottom, pour })
    })
    assert.equal(layers.length, 8)
    const part = new THREE.Group()
    part.userData.scene3dSelection = { designator: 'X1' }
    const imported = layers[0].mesh.clone()
    imported.material = imported.material.clone()
    const original = imported.material.color.getHex()
    part.add(imported)
    root.add(part)
    Palette.paint(root, {
        coveredTrackColor: 0,
        coveredFillColor: 0x550000,
        bottomCoveredTrackColor: 0x005500,
        bottomCoveredFillColor: 0x000055
    })
    for (const { mesh, color, bottom, pour } of layers) {
        assert.equal(mesh.material.color, color)
        const expected = bottom ? [0x005500, 0x000055] : [0, 0x550000]
        assert.equal(color.getHex(), expected[Number(pour)])
    }
    assert.equal(imported.material.color.getHex(), original)
    Palette.paint(root, { coveredTrackColor: TRACK, coveredFillColor: FILL })
    for (const { color, pour } of layers)
        assert.equal(color.getHex(), pour ? FILL : TRACK)
})

test('editable routes survive a layer union even when a pour covers them completely', () => {
    const scene = createScene()
    scene.sourceFormat = 'gerber'
    for (const primitive of Object.values(scene.detail).flat()) {
        primitive.hasSolderMask = true
    }
    for (const track of scene.detail.tracks) {
        track.x1 = -50
        track.x2 = 50
    }
    for (const separateCoveredCopper of [false, true]) {
        const copper = PcbScene3dGeneratedGeometryBuilder.build(
            THREE,
            'copper',
            Palette.forView(scene, { separateCoveredCopper })
        )
        for (const kind of ['tracks', 'arcs']) {
            const meshes = copper.getObjectsByProperty(
                'name',
                'mask-covered-copper-' + kind
            )
            assert.equal(meshes.length, separateCoveredCopper ? 2 : 0)
        }
    }
})

test('raised routes stay below via lips and the print', () => {
    assert.ok(Stack.routeRise > 0)
    assert.ok(Stack.routeRise < Stack.viaLip)
    assert.ok(Stack.covered + Stack.routeRise < Stack.inkPlane)
})

test('covered texts in outline fonts lie on top of pours of another color', (t) => {
    const before = globalThis.document
    globalThis.document = {
        createElement: () => ({
            getContext: () => ({
                measureText: (text) => ({
                    width: 20 * text.length,
                    actualBoundingBoxAscent: 28,
                    actualBoundingBoxDescent: 8
                }),
                clearRect() {},
                scale() {},
                fillRect() {},
                fillText() {}
            })
        })
    }
    t.after(() => {
        if (before === undefined) delete globalThis.document
        else globalThis.document = before
    })
    const place = (viewColors, repaint) => {
        const scene = createScene(viewColors)
        for (const text of scene.detail.copperTexts) text.fontType = 1
        const group = PcbScene3dCopperOutlineTextFactory.buildGroup(
            THREE,
            scene
        )
        if (repaint) Palette.paint(group, repaint)
        group.updateMatrixWorld(true)
        const found = []
        group.traverse((mesh) => {
            if (!mesh.isMesh) return
            const { z } = new THREE.Box3().setFromObject(mesh, true).max
            if (repaint)
                assert.equal(mesh.material.color.getHex(), z < 0 ? FILL : TRACK)
            found.push(Math.abs(z) - 31)
        })
        assert.equal(found.length, 2)
        return found
    }

    for (const height of place()) assertHeight(height, Stack.covered, 'text')
    for (const height of place({ coveredFillColor: FILL }))
        assertHeight(height, Stack.covered + Stack.routeRise, 'text')
    for (const height of place(
        { separateCoveredCopper: true },
        {
            coveredTrackColor: TRACK,
            bottomCoveredTrackColor: FILL
        }
    ))
        assertHeight(height, Stack.covered + Stack.routeRise, 'editable text')
})
