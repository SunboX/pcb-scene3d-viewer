import assert from 'node:assert/strict'
import test from 'node:test'

import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMLLoader } from 'three/examples/jsm/loaders/VRMLLoader.js'

import { PcbAssemblyColor } from '../src/PcbAssemblyColor.mjs'
import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbAssemblyGltfWriter } from '../src/PcbAssemblyGltfWriter.mjs'
import { PcbAssemblyStepWriter } from '../src/PcbAssemblyStepWriter.mjs'
import { PcbAssemblyWrlWriter } from '../src/PcbAssemblyWrlWriter.mjs'
import { PcbScene3dMaskCoveredCopperMaterial } from '../src/PcbScene3dMaskCoveredCopperMaterial.mjs'
import { ColoredModelFixtures as Models } from './helpers/ColoredModelFixtures.mjs'
import { ExportedBoardFixtures } from './helpers/ExportedBoardFixtures.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const MASK = 0x17396b
const DEFAULT_MASK = 0x0d522e
const COPPER = 'd99e1f'
const SIDES = ['top', 'bottom']

/**
 * Writes a packed color the way the tests compare it.
 * @param {number} rgb Packed color.
 * @returns {string}
 */
function hex(rgb) {
    return rgb.toString(16).padStart(6, '0')
}

/**
 * Returns the color of copper under a mask in the 3D view.
 * @param {number} mask Packed mask color.
 * @returns {string}
 */
function tint(mask) {
    return hex(PcbScene3dMaskCoveredCopperMaterial.resolveColor(mask))
}

/**
 * Returns the display color of a body.
 * @param {{ color: number[] }} mesh Body.
 * @returns {string}
 */
function colorOf({ color }) {
    return hex(
        PcbAssemblyColor.toDisplay(color).reduce(
            (rgb, channel) => (rgb << 8) | Math.round(channel * 255),
            0
        )
    )
}

/**
 * Exports a board of a source whose copper lies under the mask unless it says
 * otherwise.
 * @param {object} detail Shapes on the board.
 * @param {{ board?: object, scene?: object, options?: object }} [fields] Further fields.
 * @returns {Promise<{ meshes: object[], at: (side: 'top' | 'bottom', x: number, y: number) => string[], named: (name: string) => string[] }>} Bodies, the colors of the copper at a place of the scene, and those of the bodies with a name.
 */
async function build(detail, { board, scene, options } = {}) {
    const { meshes } = await PcbAssemblyGeometryBuilder.build(
        {
            sourceFormat: 'kicad',
            board: ExportedBoardFixtures.board({
                surfaceColor: MASK,
                ...board
            }),
            detail,
            ...scene
        },
        { includeModels: false, ...options }
    )
    const finders = Object.fromEntries(
        SIDES.map((side) => [
            side,
            meshes
                .filter(
                    ({ name }) =>
                        name.startsWith('copper-' + side) ||
                        name.startsWith('pad-' + side)
                )
                .map((mesh) => ({
                    color: colorOf(mesh),
                    covers: ExportedBoardFixtures.coverage([mesh], side)
                }))
        ])
    )
    return {
        meshes,
        at: (side, x, y) => [
            ...new Set(
                finders[side]
                    .filter(({ covers }) => covers(x, y))
                    .map(({ color }) => color)
            )
        ],
        named: (name) => [
            ...new Set(meshes.filter((mesh) => mesh.name === name).map(colorOf))
        ]
    }
}

/**
 * Builds a pad that is a square on both faces.
 * @param {object} fields Further fields.
 * @returns {object}
 */
function squarePad(fields) {
    return {
        x: 0,
        y: 0,
        sizeTopX: 40,
        sizeTopY: 40,
        sizeBottomX: 40,
        sizeBottomY: 40,
        shapeTop: 2,
        shapeBottom: 2,
        hasTopSolderMaskOpening: true,
        hasBottomSolderMaskOpening: true,
        ...fields
    }
}

/**
 * Lists one shape of every kind on a face.
 * @param {'top' | 'bottom'} layer Face.
 * @returns {object} Scene detail.
 */
function shapesOn(layer) {
    return {
        tracks: [{ layer, x1: -400, y1: 300, x2: -100, y2: 300, width: 20 }],
        arcs: [
            {
                layer,
                x: 300,
                y: 200,
                radius: 100,
                width: 20,
                startAngle: 0,
                sweepAngle: 90
            }
        ],
        fills: [{ layer, x1: -400, y1: -300, x2: -100, y2: -100 }],
        copperTexts: [
            {
                layer,
                x: 200,
                y: -200,
                value: 'L',
                sizeX: 60,
                sizeY: 60,
                thickness: 8
            }
        ]
    }
}

for (const layer of SIDES) {
    test(`copper under the mask has its color on the ${layer}`, async () => {
        const names = ['track', 'arc', 'fill', 'text'].map(
            (kind) => 'copper-' + layer + '-' + kind + '-1'
        )
        const detail = { ...shapesOn(layer), pads: [squarePad()] }
        for (const [surfaceColor, mask] of [
            [MASK, MASK],
            [0x242424, 0x242424],
            [undefined, DEFAULT_MASK]
        ]) {
            const { named } = await build(detail, { board: { surfaceColor } })
            for (const name of names) {
                assert.deepEqual(named(name), [tint(mask)], name)
            }
            assert.deepEqual(named('pad-' + layer + '-1'), [COPPER])
        }
    })
}

test('every file format carries the tint and the metal', async () => {
    const stepLoader = await Models.stepLoader()
    const { meshes } = await build({
        ...shapesOn('top'),
        pads: [squarePad()]
    })
    const colors = [hex(MASK), tint(MASK), COPPER].sort()
    const drawn = (root) => {
        const found = new Set()
        root.traverse(({ material }) => {
            if (material) found.add(material.color.getHexString())
        })
        return [...found].sort()
    }
    const glb = PcbAssemblyGltfWriter.write({ meshes, format: 'glb' })
    const { scene } = await new GLTFLoader().parseAsync(
        glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength),
        ''
    )
    const step = await stepLoader.loadModel({
        name: 'board.step',
        payloadText: PcbAssemblyStepWriter.write({ meshes })
    })

    assert.ok(scene instanceof THREE.Object3D)
    assert.deepEqual(drawn(scene), colors)
    assert.deepEqual(
        drawn(
            new VRMLLoader().parse(PcbAssemblyWrlWriter.write({ meshes }), '')
        ),
        colors
    )
    assert.deepEqual(
        [
            ...new Set(step.meshPayloads.map(({ color }) => Models.hex(color)))
        ].sort(),
        colors
    )
})

test('bare copper keeps its metal color', async () => {
    const track = { layer: 'top', x1: -400, x2: 400, width: 20 }
    const { named } = await build({
        tracks: [
            { ...track, y1: 200, y2: 200, hasSolderMask: false },
            { ...track, y1: 100, y2: 100, solderMaskOpening: true },
            { ...track, y1: -100, y2: -100 }
        ],
        vias: [
            {
                x: 0,
                y: -300,
                diameter: 40,
                holeDiameter: 20,
                isTentingTop: false,
                isTentingBottom: false
            }
        ]
    })
    assert.deepEqual(named('copper-top-track-1'), [COPPER])
    assert.deepEqual(named('copper-top-track-2'), [COPPER])
    assert.deepEqual(named('copper-top-track-3'), [tint(MASK)])
    assert.deepEqual(named('via-1'), [COPPER])
})

test('a track ends at a bare pad and continues under a covered one', async () => {
    const detail = {
        tracks: SIDES.map((layer) => ({
            layer,
            x1: 0,
            y1: 0,
            x2: 300,
            y2: 0,
            width: 20
        })),
        pads: [squarePad({ hasBottomSolderMaskOpening: false })]
    }
    const { at } = await build(detail)
    for (const x of [-15.1, -3.2, 4.3, 18.7]) {
        assert.deepEqual(at('top', x, 2.2), [COPPER])
        assert.deepEqual(at('bottom', x, 2.2), [tint(MASK)])
    }
    for (const side of SIDES) {
        assert.deepEqual(at(side, 24.3, 2.2), [tint(MASK)])
        assert.deepEqual(at(side, 24.3, 14.2), [])
    }
})

test('copper in a wider opening of the mask shows its metal', async () => {
    const { at, named } = await build({
        tracks: [
            { layer: 'top', x1: 0, y1: 0, x2: 300, y2: 0, width: 20 },
            { layer: 'top', x1: 0, y1: 0, x2: 0, y2: 300, width: 20 }
        ],
        fills: [{ layer: 'top', x1: -200, y1: -200, x2: 10, y2: 10 }],
        pads: [
            squarePad({
                effectiveSolderMaskExpansion: 10,
                solderMaskExpansion: 10,
                solderMaskExpansionMode: 2
            })
        ]
    })
    for (const [x, y] of [
        [5.1, 5.3],
        [25.2, 3.1],
        [3.1, 25.2],
        [-25.3, -26.1]
    ]) {
        assert.deepEqual(at('top', x, y), [COPPER], x + ' ' + y)
    }
    for (const [x, y] of [
        [35.2, 3.1],
        [3.1, 35.2],
        [-35.3, -36.1]
    ]) {
        assert.deepEqual(at('top', x, y), [tint(MASK)], x + ' ' + y)
    }
    // The opening bares the laminate where no copper lies.
    assert.deepEqual(at('top', 25.2, 25.2), [])
    assert.deepEqual(named('copper-top-bare-1'), [COPPER])
})

test('pieces of several shapes in one opening are one body', async () => {
    const expansion = {
        effectiveSolderMaskExpansion: 10,
        solderMaskExpansion: 10,
        solderMaskExpansionMode: 2
    }
    const { meshes } = await build({
        tracks: [
            { layer: 'top', x1: 0, y1: 0, x2: 300, y2: 0, width: 20 },
            { layer: 'top', x1: 0, y1: 0, x2: 0, y2: 300, width: 20 }
        ],
        fills: [{ layer: 'top', x1: 0, y1: 0, x2: 200, y2: 200 }],
        pads: [squarePad(expansion)]
    })
    const bare = meshes.filter(({ name }) => /^copper-top-bare/u.test(name))

    assert.equal(bare.length, 1)
    assert.equal(ExportedBoardFixtures.openEdges(bare[0]), 0)
})

test('a via covered on one face has both colors', async () => {
    const via = { x: 0, y: 0, diameter: 40, holeDiameter: 20 }
    const { meshes, at, named } = await build({
        tracks: SIDES.map((layer) => ({
            layer,
            x1: 0,
            y1: 0,
            x2: 300,
            y2: 0,
            width: 30
        })),
        vias: [
            { ...via, isTentingTop: false, isTentingBottom: true },
            { ...via, y: 200 }
        ]
    })
    const heights = (name) => {
        const { vertices } = meshes.find((mesh) => mesh.name === name)
        const values = vertices.map(([, , z]) => z)
        return [Math.min(...values), Math.max(...values)]
    }

    assert.deepEqual(named('via-1-top'), [COPPER])
    assert.deepEqual(named('via-1-bottom'), [tint(MASK)])
    assert.deepEqual(named('via-2'), [tint(MASK)])
    const [low, high] = heights('via-2')
    assert.deepEqual(heights('via-1-top'), [0, high])
    assert.deepEqual(heights('via-1-bottom'), [low, 0])
    // The track shows on the bare ring and is covered beside it.
    assert.deepEqual(at('top', 15.1, 2.1), [COPPER])
    assert.deepEqual(at('top', 25.1, 2.1), [tint(MASK)])
    assert.deepEqual(at('bottom', 15.1, 2.1), [tint(MASK)])
})

test('a letter gives way to a bare pad', async () => {
    const copperTexts = [
        {
            layer: 'top',
            x: -100,
            y: 0,
            value: 'L',
            sizeX: 200,
            sizeY: 200,
            thickness: 24
        }
    ]
    const letter = await build({ copperTexts })
    const [{ vertices }] = letter.meshes.filter(({ name }) =>
        name.startsWith('copper-top-text')
    )
    const range = (axis) => {
        const values = vertices.map((vertex) => vertex[axis])
        return [Math.min(...values), Math.max(...values)]
    }
    const [left, right] = range(0)
    const [low, high] = range(1)
    const pad = { x: left, y: -(low + high) / 2 }
    const divided = await build({ copperTexts, pads: [squarePad(pad)] })
    const isInPad = (x, y) =>
        Math.abs(x - pad.x) < 20 && Math.abs(y - pad.y) < 20
    let crossed = 0
    for (let x = left + 1.3; x < right; x += 5.1) {
        for (let y = -high + 1.7; y < -low; y += 5.3) {
            const colors = letter.at('top', x, y)
            if (isInPad(x, y)) {
                crossed += colors.length
                assert.deepEqual(divided.at('top', x, y), [COPPER])
            } else {
                assert.deepEqual(divided.at('top', x, y), colors)
                if (colors.length) assert.deepEqual(colors, [tint(MASK)])
            }
        }
    }
    assert.ok(crossed)
})

test('chosen colors win over the mask of the file', async () => {
    const detail = {
        tracks: shapesOn('top').tracks,
        fills: shapesOn('bottom').fills,
        pads: [squarePad()]
    }
    const { named } = await build(detail, {
        options: {
            boardColors: {
                coveredTrackColor: 0x112233,
                bottomCoveredFillColor: 0x445566
            }
        }
    })
    assert.deepEqual(named('copper-top-track-1'), ['112233'])
    assert.deepEqual(named('copper-bottom-fill-1'), ['445566'])
    assert.deepEqual(named('pad-top-1'), [COPPER])

    const { named: tinted } = await build(detail, {
        options: { boardColors: { surfaceColor: 0x702020 } }
    })
    assert.deepEqual(tinted('copper-top-track-1'), [tint(0x702020)])
})

test('copper has the tint of the board below it', async () => {
    const contour = (left, surfaceColor) =>
        ExportedBoardFixtures.board({
            minX: left,
            widthMil: 400,
            centerX: left + 200,
            surfaceColor,
            segments: PolygonFixtures.rectangle(
                left,
                -450,
                left + 400,
                450
            ).map(({ x, y }, index, corners) => {
                const next = corners[(index + 1) % corners.length]
                return { type: 'line', x1: x, y1: y, x2: next.x, y2: next.y }
            })
        })
    const track = { layer: 'top', y1: 0, y2: 0, width: 20 }
    const { named } = await build(
        {
            tracks: [
                { ...track, x1: -500, x2: -300 },
                { ...track, x1: 300, x2: 500 }
            ]
        },
        {
            board: {
                contours: [contour(-600, 0x702020), contour(200, 0x242424)]
            }
        }
    )
    assert.deepEqual(named('copper-top-track-1'), [tint(0x702020)])
    assert.deepEqual(named('copper-top-track-2'), [tint(0x242424)])
})

test('a board that says nothing on its mask shows all copper', async () => {
    const pad = squarePad()
    delete pad.hasTopSolderMaskOpening
    delete pad.hasBottomSolderMaskOpening
    const { meshes } = await build(
        {
            ...shapesOn('top'),
            pads: [pad],
            vias: [{ x: 0, y: 200, diameter: 40, holeDiameter: 20 }]
        },
        { scene: { sourceFormat: undefined } }
    )
    for (const mesh of meshes.filter(({ name }) => name !== 'board')) {
        assert.equal(colorOf(mesh), COPPER, mesh.name)
    }
})

test('a tint changes neither the outline nor the height of the copper', async () => {
    const detail = {
        tracks: [
            { layer: 'top', x1: 0, y1: 0, x2: 300, y2: 120, width: 20 },
            { layer: 'top', x1: 0, y1: 0, x2: -200, y2: 90, width: 14 }
        ],
        fills: [{ layer: 'top', x1: -180, y1: -160, x2: 12, y2: 14 }],
        pads: [
            squarePad({
                rotation: 30,
                effectiveSolderMaskExpansion: 6,
                solderMaskExpansion: 6,
                solderMaskExpansionMode: 2
            }),
            squarePad({ x: 300, y: 120, holeDiameter: 18 })
        ]
    }
    const tinted = await build(detail)
    const plain = await build(
        {
            ...detail,
            tracks: detail.tracks.map((item) => ({
                ...item,
                hasSolderMask: false
            })),
            fills: detail.fills.map((item) => ({
                ...item,
                hasSolderMask: false
            }))
        },
        {}
    )
    const top = ({ meshes }) =>
        Math.max(...meshes.flatMap(({ vertices }) => vertices.map((v) => v[2])))

    assert.equal(top(tinted), top(plain))
    for (let x = -250.3; x < 360; x += 7.7) {
        for (let y = -180.1; y < 180; y += 7.3) {
            const colors = tinted.at('top', x, y)
            assert.equal(
                colors.length,
                plain.at('top', x, y).length,
                x + ' ' + y
            )
        }
    }
})
