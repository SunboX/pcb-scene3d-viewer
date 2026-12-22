import assert from 'node:assert/strict'
import test from 'node:test'

import {
    PcbAssemblyBoardArtwork,
    PcbAssemblyGltfValidator,
    PcbAssemblyGltfWriter
} from '../src/scene3d.mjs'
import { AssemblyExportFixtures as Fixtures } from './helpers/AssemblyExportFixtures.mjs'

const PNG = (text) =>
    'data:image/png;base64,' + Buffer.from(text).toString('base64')
const METERS_PER_MIL = 0.0000254

/**
 * Reads the values of an accessor.
 * @param {object} gltf GLTF document with embedded buffers.
 * @param {number} index Accessor index.
 * @returns {number[][]}
 */
function readAccessor(gltf, index) {
    const accessor = gltf.accessors[index]
    const view = gltf.bufferViews[accessor.bufferView]
    const bytes = Buffer.from(gltf.buffers[0].uri.split(',')[1], 'base64')
    const size = { VEC2: 2, VEC3: 3 }[accessor.type]
    const start = (view.byteOffset || 0) + (accessor.byteOffset || 0)

    return Array.from({ length: accessor.count }, (_entry, row) =>
        Array.from({ length: size }, (_value, column) =>
            bytes.readFloatLE(start + (row * size + column) * 4)
        )
    )
}

/**
 * Lists the corners of the faces that carry one picture.
 * @param {object} gltf GLTF document.
 * @param {string} uri Picture.
 * @returns {{ x: number, y: number, z: number, u: number, v: number }[]} Position in mils and place in the picture.
 */
function cornersWithPicture(gltf, uri) {
    return gltf.meshes.flatMap((mesh) =>
        mesh.primitives.flatMap((primitive) => {
            const texture =
                gltf.materials[primitive.material].pbrMetallicRoughness
                    .baseColorTexture
            const image = gltf.textures?.[texture?.index]?.source
            if (gltf.images?.[image]?.uri !== uri) return []

            const places = readAccessor(gltf, primitive.attributes.TEXCOORD_0)
            return readAccessor(gltf, primitive.attributes.POSITION).map(
                ([x, y, z], index) => ({
                    x: x / METERS_PER_MIL,
                    y: -z / METERS_PER_MIL,
                    z: y / METERS_PER_MIL,
                    u: places[index][0],
                    v: places[index][1]
                })
            )
        })
    )
}

/**
 * Exports a scene with a picture on both faces as GLTF.
 * @param {object} scene Scene description.
 * @returns {Promise<object>}
 */
async function exportWithPictures(scene) {
    const { meshes } = await Fixtures.export(scene)

    return PcbAssemblyGltfWriter.write({
        name: 'artwork',
        format: 'gltf',
        meshes: PcbAssemblyBoardArtwork.apply(meshes, scene, {
            top: PNG('top'),
            bottom: PNG('bottom')
        })
    })
}

test('the pictures cover the area of the board on both faces', async () => {
    for (const coordinateSystem of [undefined, 'kicad-3d-y-up']) {
        const gltf = await exportWithPictures(
            Fixtures.scene({ coordinateSystem })
        )

        for (const [name, isTop] of [
            ['top', true],
            ['bottom', false]
        ]) {
            const corners = cornersWithPicture(gltf, PNG(name))
            assert.ok(corners.length >= 3, name)
            for (const { x, y, z, u, v } of corners) {
                assert.equal(z > 0, isTop)
                assert.ok(Math.abs(u - (x + 1000) / 2000) < 1e-4)
                assert.ok(Math.abs(v - (500 - y) / 1000) < 1e-4)
            }
        }
    }
})

test('every outline of a board with several outlines shows its own part of the pictures', async () => {
    const outline = (minX, maxX, minY, maxY) => ({
        widthMil: maxX - minX,
        heightMil: maxY - minY,
        minX,
        minY,
        segments: [
            { type: 'line', x1: minX, y1: minY, x2: maxX, y2: minY },
            { type: 'line', x1: maxX, y1: minY, x2: maxX, y2: maxY },
            { type: 'line', x1: maxX, y1: maxY, x2: minX, y2: maxY },
            { type: 'line', x1: minX, y1: maxY, x2: minX, y2: minY }
        ]
    })
    const scene = Fixtures.scene()
    scene.board = {
        ...scene.board,
        minX: 100,
        minY: 200,
        centerX: 1100,
        centerY: 700,
        contours: [outline(100, 900, 200, 1200), outline(1300, 2100, 200, 600)]
    }
    scene.detail.pads = []
    const corners = cornersWithPicture(
        await exportWithPictures(scene),
        PNG('top')
    )
    const right = corners.filter(({ x }) => x > 0)

    assert.ok(right.length >= 3)
    for (const { x, y, u, v } of corners) {
        assert.ok(Math.abs(u - (x + 1000) / 2000) < 1e-4)
        assert.ok(Math.abs(v - (500 - y) / 1000) < 1e-4)
    }
    // This scene counts y down, so the low outline lies in the north.
    assert.ok(Math.min(...right.map(({ v }) => v)) < 1e-4)
    assert.ok(Math.abs(Math.max(...right.map(({ v }) => v)) - 0.4) < 1e-4)
})

test('a picture is shown in its own colors and does not repeat', async () => {
    const gltf = await exportWithPictures(Fixtures.scene())
    const pictured = gltf.materials.filter(
        (material) => material.pbrMetallicRoughness.baseColorTexture
    )

    assert.equal(pictured.length, 2)
    for (const material of pictured) {
        assert.deepEqual(
            material.pbrMetallicRoughness.baseColorFactor,
            [1, 1, 1, 1]
        )
    }
    assert.equal(gltf.samplers[0].wrapS, 33071)
    assert.equal(gltf.samplers[0].wrapT, 33071)
})

test('pictures that GLTF does not know are left out', async () => {
    const scene = Fixtures.scene()
    const { meshes } = await Fixtures.export(scene)
    const svg = 'data:image/svg+xml;base64,PHN2Zy8+'

    for (const format of ['gltf', 'glb']) {
        const file = PcbAssemblyGltfWriter.write({
            format,
            meshes: PcbAssemblyBoardArtwork.apply(meshes, scene, {
                top: svg,
                bottom: PNG('bottom')
            })
        })
        assert.deepEqual(PcbAssemblyGltfValidator.validate(file), [])
        const text =
            format === 'glb'
                ? Buffer.from(file).toString('latin1')
                : JSON.stringify(file)
        assert.equal(text.includes('svg'), false)
        assert.ok(text.includes('image/png'))
    }
})

test('the validator reports pictures that GLTF does not know', () => {
    const gltf = PcbAssemblyGltfWriter.write({ format: 'gltf', meshes: [] })
    const codes = (images) =>
        PcbAssemblyGltfValidator.validate({ ...gltf, images }).map(
            (issue) => issue.code
        )

    assert.deepEqual(codes([{ uri: 'data:image/svg+xml;base64,PHN2Zy8+' }]), [
        'gltf_image_type_invalid'
    ])
    assert.deepEqual(
        codes([
            { uri: PNG('x') },
            { uri: 'board.jpg' },
            { mimeType: 'image/jpeg', bufferView: 0 }
        ]),
        []
    )
})

test('a scene without a board size or without pictures stays as it is', async () => {
    const scene = Fixtures.scene()
    const { meshes } = await Fixtures.export(scene)

    assert.equal(PcbAssemblyBoardArtwork.apply(meshes, scene, null), meshes)
    assert.equal(PcbAssemblyBoardArtwork.area({ board: {} }), null)
    assert.equal(
        PcbAssemblyBoardArtwork.apply(meshes, {}, { top: PNG('top') }),
        meshes
    )
})
