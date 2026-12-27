import assert from 'node:assert/strict'
import test from 'node:test'

import * as THREE from 'three'

import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbScene3dCopperFactory } from '../src/PcbScene3dCopperFactory.mjs'
import { PcbScene3dCopperLayerFilter } from '../src/PcbScene3dCopperLayerFilter.mjs'
import { PcbScene3dPadCopperSide } from '../src/PcbScene3dPadCopperSide.mjs'

const SIDES = /** @type {const} */ (['top', 'bottom'])

/** Sizes of a pad whose source states the same ones for every layer. */
const ALL_SIZES = {
    sizeTopX: 40,
    sizeTopY: 20,
    sizeMidX: 40,
    sizeMidY: 20,
    sizeBottomX: 40,
    sizeBottomY: 20
}

/**
 * Builds an invented board with the given copper.
 * @param {object} detail Copper primitives.
 * @returns {object}
 */
function createScene(detail) {
    return {
        board: {
            widthMil: 400,
            heightMil: 200,
            thicknessMil: 60,
            minX: 0,
            minY: 0,
            centerX: 200,
            centerY: 100
        },
        detail
    }
}

/**
 * Builds the export of invented copper and names the face of every body.
 * @param {object} detail Copper primitives.
 * @param {(step: object) => void} [onStep] Listener for finished steps.
 * @returns {Promise<string[]>} Mesh names with the face the copper lies on.
 */
async function exportedCopper(detail, onStep) {
    const { meshes } = await PcbAssemblyGeometryBuilder.build(
        createScene(detail),
        {
            progress: {
                advance: async (units, message, step) => onStep?.(step)
            }
        }
    )
    return meshes
        .filter((mesh) => /^(copper|pad)-/u.test(mesh.name))
        .map((mesh) => {
            const isTop = mesh.vertices.every(([, , z]) => z > 0)
            return mesh.name + ' ' + (isTop ? 'above' : 'below')
        })
}

/**
 * Names the faces a pad shows copper on in the 3D view.
 * @param {object} pad Pad primitive.
 * @returns {string[]}
 */
function viewFaces(pad) {
    const group = PcbScene3dCopperFactory.buildGroup(
        THREE,
        { pads: [pad] },
        32,
        -32,
        (x, y) => ({ x, y })
    )
    const faces = new Set()
    group.updateMatrixWorld(true)
    group.traverse((node) => {
        if (!node.isMesh) return
        const { z } = new THREE.Box3()
            .setFromObject(node)
            .getCenter(new THREE.Vector3())
        faces.add(z > 0 ? 'top' : 'bottom')
    })
    return SIDES.filter((side) => faces.has(side))
}

test('copper primitives name their outer face by number or by name', () => {
    const sides = [
        { layerId: 1 },
        { layerId: 32 },
        { layerCode: 32 },
        { layerId: 2, layer: 'top' },
        { layerId: 40 },
        { layer: 'F.Cu' },
        { layerName: 'Bottom Layer' },
        { side: 'back' },
        { layer: 'inner1' },
        { layer: 'In1.Cu' },
        {}
    ].map((primitive) => PcbScene3dCopperLayerFilter.side(primitive))

    assert.deepEqual(sides, [
        'top',
        'bottom',
        'bottom',
        null,
        null,
        'top',
        'bottom',
        'bottom',
        null,
        null,
        null
    ])
})

test('pads show copper on the faces of their layer in view and export', async () => {
    const cases = [
        ['top layer', { ...ALL_SIZES, layerId: 1 }, ['top']],
        ['bottom layer', { ...ALL_SIZES, layerId: 32 }, ['bottom']],
        ['inner layer', { ...ALL_SIZES, layerId: 5 }, []],
        ['all layers', { ...ALL_SIZES, layerId: 74 }, ['top', 'bottom']],
        [
            'drilled pad named on one layer',
            { ...ALL_SIZES, layerId: 1, holeDiameter: 10 },
            ['top', 'bottom']
        ],
        ['no layer', ALL_SIZES, ['top', 'bottom']],
        ['only a top size', { sizeTopX: 40, sizeTopY: 20 }, ['top']],
        [
            'only a bottom size',
            { sizeBottomX: 40, sizeBottomY: 20 },
            ['bottom']
        ],
        [
            'only a middle size',
            { sizeMidX: 40, sizeMidY: 20 },
            ['top', 'bottom']
        ]
    ]

    for (const [name, fields, expected] of cases) {
        const pad = { x: 200, y: 100, shapeTop: 2, shapeBottom: 2, ...fields }
        const exported = await exportedCopper({ pads: [pad] })

        assert.deepEqual(
            SIDES.filter((side) => PcbScene3dPadCopperSide.reaches(pad, side)),
            expected,
            name
        )
        assert.deepEqual(viewFaces(pad), expected, name + ' in the view')
        assert.deepEqual(
            exported,
            expected.map((side) =>
                side === 'top' ? 'pad-top-1 above' : 'pad-bottom-1 below'
            ),
            name + ' in the export'
        )
    }
})

test('exported pads with one plain size follow their layer or their hole', async () => {
    const pads = [
        { x: 50, y: 50, diameter: 30 },
        { x: 150, y: 50, diameter: 30, layer: 'bottom' },
        { x: 250, y: 50, diameter: 30, holeDiameter: 10 }
    ]

    assert.deepEqual(await exportedCopper({ pads }), [
        'pad-top-1 above',
        'pad-bottom-2 below',
        'pad-top-3 above',
        'pad-bottom-3 below'
    ])
})

test('exported copper lies on the face of its layer and leaves out inner layers', async () => {
    const line = { x1: 50, x2: 150, width: 10 }
    const arc = {
        x: 200,
        y: 100,
        radius: 40,
        startAngle: 0,
        endAngle: 90,
        width: 10
    }
    const area = {
        points: [
            { x: 250, y: 50 },
            { x: 300, y: 50 },
            { x: 300, y: 90 }
        ]
    }
    const layers = [{ layerId: 1 }, { layerId: 2 }, { layerId: 32 }, {}]
    const steps = []
    const names = await exportedCopper(
        {
            tracks: layers.map((layer, index) => ({
                ...line,
                y1: 20 * index,
                y2: 20 * index,
                ...layer
            })),
            arcs: layers.map((layer) => ({ ...arc, ...layer })),
            fills: layers.map((layer) => ({ ...area, ...layer }))
        },
        (step) => steps.push(step)
    )

    assert.deepEqual(
        names.map((name) => name.replace(/(-fill-\d+)\S*/u, '$1')),
        ['track', 'arc', 'fill'].flatMap((kind) => [
            `copper-top-${kind}-1 above`,
            `copper-bottom-${kind}-3 below`,
            `copper-top-${kind}-4 above`
        ])
    )
    // Primitives without a body still count as done.
    assert.equal(
        steps.filter((step) => step.stage === 'copper-tracks').length,
        4
    )
})
