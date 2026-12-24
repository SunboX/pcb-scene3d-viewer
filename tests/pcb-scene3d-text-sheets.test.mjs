import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dTrueTypeTextFactory } from '../src/PcbScene3dTrueTypeTextFactory.mjs'
import { PcbScene3dViewCompensation } from '../src/PcbScene3dViewCompensation.mjs'

const LETTER_WIDTH = 20

/**
 * Replaces the document of the browser by one whose canvases note where every
 * line was written. All letters are 20 mils wide.
 * @param {import('node:test').TestContext} t Test context.
 * @returns {void}
 */
function writeWithFakeFont(t) {
    const before = globalThis.document
    globalThis.document = {
        createElement: () => {
            const canvas = { width: 0, height: 0, written: [] }
            const area = {}
            const context = {
                measureText: (text) => ({
                    width: text.length * LETTER_WIDTH,
                    actualBoundingBoxAscent: 28,
                    actualBoundingBoxDescent: 8
                }),
                setTransform: (scale, b, c, d, x, y) =>
                    Object.assign(area, { scale, x, y }),
                save() {},
                restore() {},
                beginPath() {},
                clip() {},
                rect: (x, y, width, height) =>
                    Object.assign(area, {
                        width: Math.ceil(width * area.scale),
                        height: Math.ceil(height * area.scale)
                    }),
                fillRect() {},
                fillText: (text) => canvas.written.push({ text, ...area })
            }
            return Object.assign(canvas, { getContext: () => context })
        }
    }
    t.after(() => {
        if (before === undefined) delete globalThis.document
        else globalThis.document = before
    })
}

/**
 * Builds texts in an outline font the way a view shows them.
 * @param {object[]} texts Differences to a plain text.
 * @param {{ mirrorY?: boolean, viewScale?: object }} [options] Side of the board and direction of the view.
 * @returns {any[]} Meshes.
 */
function show(texts, { mirrorY = false, viewScale } = {}) {
    const group = PcbScene3dTrueTypeTextFactory.buildGroup(
        THREE,
        texts.map((changes) => ({
            value: 'TEXT',
            x: 0,
            y: 0,
            sizeX: 40,
            fontType: 1,
            ...changes
        })),
        30,
        (x, y) => ({ x: x - 500, y: y - 300 }),
        { mirrorY }
    )
    PcbScene3dViewCompensation.apply(group, viewScale)
    group.updateMatrixWorld(true)
    return group.children
}

/**
 * Finds the corners of the picture of every text in the view.
 * @param {any[]} meshes Meshes.
 * @returns {Map<string, { corners: number[][], front: number, light: number }>} Corners from the lower left one, and the sides that the front of the text and the light on it look to, by text.
 */
function pictures(meshes) {
    const found = new Map()
    for (const mesh of meshes) {
        const { position, normal, uv } = mesh.geometry.attributes
        const canvas = mesh.material.alphaMap.image
        const at = (index) =>
            new THREE.Vector3()
                .fromBufferAttribute(position, index)
                .applyMatrix4(mesh.matrixWorld)
        const faces = mesh.geometry.index.array
        for (const { text, x, y, width, height } of canvas.written) {
            const vertices = [
                [x, y + height],
                [x + width, y + height],
                [x, y],
                [x + width, y]
            ].map(([column, row]) =>
                Array.from({ length: uv.count }, (_, index) => index).find(
                    (index) =>
                        Math.abs(uv.getX(index) * canvas.width - column) <
                            0.01 &&
                        Math.abs((1 - uv.getY(index)) * canvas.height - row) <
                            0.01
                )
            )
            const first = [...faces].findIndex((index) =>
                vertices.includes(index)
            )
            const [a, b, c] = [0, 1, 2].map((step) => at(faces[first + step]))
            const turn = b.sub(a).cross(c.sub(a)).z
            found.set(text, {
                corners: vertices.map((index) =>
                    at(index)
                        .toArray()
                        .map((value) => Math.round(value * 1000) / 1000 + 0)
                ),
                // three.js turns the faces of flipped meshes back.
                front: Math.sign(turn * mesh.matrixWorld.determinant()),
                light: Math.sign(normal.getZ(vertices[0]))
            })
        }
    }
    return found
}

const TEXTS = [
    { value: 'R1', x: 100, y: 200 },
    { value: 'LONG NAME', x: 700, y: 100, rotation: 90, sizeX: 60 },
    { value: 'U7', x: 300, y: 500, rotation: 37, hAlign: 'center' },
    { value: 'BACK', x: 650, y: 450, rotation: 200, mirrored: true },
    { value: 'R2', x: 120, y: 220, hAlign: 'right', vAlign: 'top' }
]

for (const [name, options] of [
    ['from above', { viewScale: { x: 1, y: 1, z: 1 } }],
    ['when the view turns them over', { viewScale: { x: 1, y: -1, z: 1 } }],
    ['on the bottom', { mirrorY: true, viewScale: { x: -1, y: 1, z: 1 } }]
]) {
    test(`texts on a shared sheet lie where they lie alone ${name}`, (t) => {
        writeWithFakeFont(t)
        const shared = show(TEXTS, options)
        assert.equal(shared.length, 1)
        const alone = TEXTS.flatMap((text) => [...show([text], options)])
        assert.equal(alone.length, TEXTS.length)
        const expected = pictures(alone)
        assert.equal(expected.size, TEXTS.length)
        assert.deepEqual(pictures(shared), expected)
    })
}

test('many texts need few pictures, and none touches another one', (t) => {
    writeWithFakeFont(t)
    const meshes = show(
        Array.from({ length: 200 }, (_, index) => ({
            value: 'N' + 'x'.repeat(index % 7) + index,
            x: (index % 20) * 150,
            y: Math.floor(index / 20) * 100,
            sizeX: 30 + (index % 11) * 4
        }))
    )
    assert.ok(meshes.length < 4, meshes.length + ' meshes')
    let count = 0
    for (const { material } of meshes) {
        const { written, width, height } = material.alphaMap.image
        assert.ok(width <= 2048 && height <= 2048)
        assert.deepEqual([width % 16, height % 16], [0, 0])
        count += written.length
        written.forEach((text, index) => {
            // Smaller versions of the picture show texts as they do alone.
            assert.deepEqual(
                [text.x % 16, (height - text.y - text.height) % 16],
                [0, 0]
            )
            assert.ok(text.x >= 0 && text.x + text.width <= width)
            assert.ok(text.y >= 0 && text.y + text.height <= height)
            for (const other of written.slice(index + 1)) {
                const gap = Math.max(
                    other.x - text.x - text.width,
                    text.x - other.x - other.width,
                    other.y - text.y - text.height,
                    text.y - other.y - other.height
                )
                assert.ok(gap >= 8, text.text + ' beside ' + other.text)
            }
        })
    }
    assert.equal(count, 200)
})

test('inverted texts and texts larger than a sheet keep their own picture', (t) => {
    writeWithFakeFont(t)
    const meshes = show([
        { value: 'A' },
        { value: 'B' },
        { value: 'FILLED', isInverted: true },
        { value: 'M'.repeat(60) }
    ])
    assert.deepEqual(
        meshes
            .map(({ material }) =>
                material.alphaMap.image.written.map(({ text }) => text[0])
            )
            .sort((left, right) => left.length - right.length),
        [['F'], ['M'], ['A', 'B']]
    )
})

test('shared texts are drawn before translucent parts above them', (t) => {
    writeWithFakeFont(t)
    const [sheet] = show([{ value: 'A' }, { value: 'B' }])
    assert.ok(sheet.renderOrder < 0)
    // Outline texts on copper lie below the silkscreen.
    assert.ok(sheet.renderOrder > -1)
})
