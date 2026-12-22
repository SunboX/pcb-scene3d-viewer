import assert from 'node:assert/strict'
import test from 'node:test'

import * as THREE from 'three'

import { PcbAssemblyColor } from '../src/PcbAssemblyColor.mjs'
import { PcbAssemblyGltfWriter } from '../src/PcbAssemblyGltfWriter.mjs'
import { PcbAssemblyModelMeshLoader } from '../src/PcbAssemblyModelMeshLoader.mjs'
import { PcbScene3dExternalModelGroupLoader } from '../src/PcbScene3dExternalModelGroupLoader.mjs'
import { AssemblyExportFixtures as Fixtures } from './helpers/AssemblyExportFixtures.mjs'
import { ThreeMfFixtures as Files } from './helpers/ThreeMfFixtures.mjs'

const MIL_PER_MM = 1000 / 25.4
const WEDGE = [
    [0, 0, 0],
    [3, 0, 0],
    [0, 1, 0],
    [0, 0, 2]
]

/**
 * Loads a 3MF file as the assembly export does.
 * @param {Uint8Array} bytes File bytes.
 * @param {object} [model] Further fields of the model.
 * @returns {Promise<object[]>}
 */
function load(bytes, model = {}) {
    return new PcbAssemblyModelMeshLoader({ stepLoader: {} }).loadPlacement({
        externalModel: {
            name: 'body.3mf',
            format: '3mf',
            payloadBytes: bytes,
            ...model
        }
    })
}

/**
 * Lists the different vertices of meshes in hundredths of a millimeter.
 * @param {object[]} meshes Meshes in mils.
 * @returns {string[]}
 */
function distinct(meshes) {
    return Fixtures.distinct(
        meshes
            .flatMap((mesh) => mesh.vertices)
            .map((vertex) => vertex.map((value) => (value / MIL_PER_MM) * 100))
    )
}

/**
 * Lists points in the form of `distinct`.
 * @param {number[][]} points Points in millimeters.
 * @returns {string[]}
 */
function expected(points) {
    return Fixtures.distinct(
        points.map((point) => point.map((value) => value * 100))
    )
}

test('exports read 3MF bodies with their faces outwards', async () => {
    const [mesh, ...others] = await load(Files.wedge())

    assert.equal(others.length, 0)
    assert.deepEqual(distinct([mesh]), expected(WEDGE))
    assert.equal(mesh.faces.length, 4)
    assert.ok(Math.abs(Fixtures.volume(mesh) / MIL_PER_MM ** 3 - 1) < 1e-9)
    assert.deepEqual(mesh.color, [1, 1, 1])
})

test('the unit of a 3MF file applies to the export and to the 3D view', async () => {
    const units = {
        micron: 0.001,
        millimeter: 1,
        centimeter: 10,
        inch: 25.4,
        foot: 304.8,
        meter: 1000
    }

    for (const [unit, millimeters] of [
        ...Object.entries(units).map(([name, size]) => [
            `unit="${name}"`,
            size
        ]),
        ['', 1],
        ['unit="unknown"', 1]
    ]) {
        const bytes = Files.wedge(unit)
        const [mesh] = await load(bytes)
        const width = Math.max(...mesh.vertices.map(([x]) => x))
        const scales = []
        await PcbScene3dExternalModelGroupLoader.load(
            THREE,
            { format: '3mf', name: 'body.3mf', data: bytes },
            null,
            '',
            {
                createModelLoader: () => ({
                    parse: () => ({
                        scale: { setScalar: (value) => scales.push(value) }
                    })
                })
            }
        )

        assert.ok(
            Math.abs(width / (3 * millimeters * MIL_PER_MM) - 1) < 1e-9,
            unit
        )
        assert.ok(Math.abs((3 * scales[0]) / width - 1) < 1e-9, unit)
    }
})

test('items and components of 3MF files are placed one inside the other', async () => {
    const meshes = await load(
        Files.pack(
            Files.part(
                `<object id="1" type="model" name="Body &amp; lid">${Files.wedgeMesh()}</object>` +
                    '<object id="2" type="model"><components>' +
                    // Turned by 90 degrees around z, then moved by 10 in x.
                    '<component objectid="1" transform="0 1 0 -1 0 0 0 0 1 10 0 0"/>' +
                    '<component objectid="1"/></components></object>',
                // Twice as large, then moved by 5 in y.
                '<item objectid="2" transform="2 0 0 0 2 0 0 0 2 0 5 0"/>'
            )
        )
    )

    assert.deepEqual(
        distinct([meshes[0]]),
        expected(WEDGE.map(([x, y, z]) => [20 - 2 * y, 5 + 2 * x, 2 * z]))
    )
    assert.deepEqual(
        distinct([meshes[1]]),
        expected(WEDGE.map(([x, y, z]) => [2 * x, 5 + 2 * y, 2 * z]))
    )
    assert.deepEqual(
        meshes.map((mesh) => mesh.name),
        ['Body & lid', 'Body & lid']
    )
})

test('mirrored parts of 3MF files keep their faces outwards', async () => {
    const [mesh] = await load(
        Files.pack(
            Files.part(
                `<object id="1">${Files.wedgeMesh()}</object>`,
                '<item objectid="1" transform="-1 0 0 0 1 0 0 0 1 0 0 0"/>'
            )
        )
    )

    assert.ok(Fixtures.volume(mesh) > 0)
})

test('objects of other model parts are found by part and id', async () => {
    const larger = Files.wedgeMesh().replace('x="3"', 'x="7"')
    const meshes = await load(
        Files.pack(
            {
                '3D/Objects/lid.model': Files.part(
                    `<object id="1">${larger}</object>`,
                    ''
                ),
                '3D/main.model': Files.part(
                    `<object id="1">${Files.wedgeMesh()}</object>` +
                        '<object id="2"><components>' +
                        '<component p:path="/3D/objects/lid.model" objectid="1"/>' +
                        '</components></object>',
                    '<item objectid="2"/>'
                )
            },
            '3D/main.model'
        )
    )

    assert.equal(meshes.length, 1)
    assert.ok(distinct(meshes).includes('700 0 0'))
})

test('colors of 3MF objects and triangles become the colors of the meshes', async () => {
    const meshes = await load(
        Files.pack(
            Files.part(
                '<basematerials id="1"><base name="a" displaycolor="#FF0000"/>' +
                    '<base name="b" displaycolor="#0000FF80"/></basematerials>' +
                    '<m:colorgroup id="5"><m:color color="#00FF00"/></m:colorgroup>' +
                    `<object id="2" pid="1" pindex="0">${Files.wedgeMesh([
                        '',
                        'p1="1"',
                        'pid="5" p1="0"',
                        ''
                    ])}</object>`,
                '<item objectid="2"/>'
            )
        )
    )

    assert.deepEqual(
        meshes.map((mesh) => [mesh.faces.length, mesh.color]),
        [
            [2, [1, 0, 0]],
            [1, [0, 0, 1]],
            [1, [0, 1, 0]]
        ]
    )
    assert.equal(meshes[0].opacity, undefined)
    assert.ok(Math.abs(meshes[1].opacity - 128 / 255) < 1e-9)
})

test('triangles that blend 3MF colors keep the color of every corner', async () => {
    const colors = ['#804000', '#400000', '#000080']
    const [mesh, ...others] = await load(
        Files.pack(
            Files.part(
                '<m:colorgroup id="5">' +
                    colors
                        .map((color) => `<m:color color="${color}"/>`)
                        .join('') +
                    '</m:colorgroup>' +
                    `<object id="2" pid="5">${Files.wedgeMesh(
                        Array(4).fill('p1="0" p2="1" p3="2"')
                    )}</object>`,
                '<item objectid="2"/>'
            )
        )
    )
    const shown = mesh.faces[0].map(
        (index) =>
            '#' +
            PcbAssemblyColor.toDisplay(
                mesh.color.map(
                    (value, channel) =>
                        value * mesh.vertexColors[index][channel]
                )
            )
                .map((value) =>
                    Math.round(value * 255)
                        .toString(16)
                        .padStart(2, '0')
                )
                .join('')
    )

    assert.equal(others.length, 0)
    assert.deepEqual(shown, colors)
})

test('3MF files that show nothing or cannot be read are reported', async () => {
    const wedge = `<object id="1">${Files.wedgeMesh()}</object>`
    const loop =
        '<object id="1"><components><component objectid="1"/></components></object>'

    for (const text of [
        Files.part(wedge, ''),
        Files.part(wedge, '<item objectid="9"/>'),
        Files.part(loop, '<item objectid="1"/>'),
        Files.part(`<!-- ${wedge} -->`, '<item objectid="1"/>')
    ]) {
        await assert.rejects(
            load(Files.pack(text)),
            /No triangle geometry was found in 3MF/u
        )
    }
    await assert.rejects(
        load(Files.pack({})),
        /No model part was found in 3MF/u
    )
    await assert.rejects(load(new Uint8Array([1, 2, 3, 4])))
})

test('triangles without all of their vertices are left out', async () => {
    const [mesh] = await load(
        Files.pack(
            Files.part(
                `<object id="1">${Files.wedgeMesh().replace('v1="1"', 'v1="8"')}</object>`,
                '<item objectid="1"/>'
            )
        )
    )

    assert.equal(mesh.faces.length, 3)
})

test('whole boards hold 3MF models in the same place as WRL models', async () => {
    const scale = { x: MIL_PER_MM, y: MIL_PER_MM, z: MIL_PER_MM }

    for (const mountSide of ['top', 'bottom']) {
        const [threeMf, wrl] = await Promise.all(
            [
                {
                    externalModel: {
                        name: 'body.3mf',
                        format: '3mf',
                        payloadBytes: Files.wedge()
                    }
                },
                {
                    externalModel: Fixtures.wedgeModel(),
                    modelTransform: { scale }
                }
            ].map((fields) =>
                Fixtures.export(
                    Fixtures.scene({
                        components: [{ designator: 'U1' }],
                        externalPlacements: [
                            {
                                designator: 'U1',
                                mountSide,
                                positionMil: { x: 200, y: 100 },
                                rotationDeg: 30,
                                ...fields
                            }
                        ]
                    })
                )
            )
        )
        const [body, expectedBody] = [threeMf, wrl].map(({ meshes }) =>
            meshes.find((mesh) => mesh.name.startsWith('component-U1'))
        )

        assert.deepEqual(threeMf.diagnostics, [])
        assert.equal(body.vertices.length, 4)
        assert.deepEqual(
            Fixtures.distinct(body.vertices),
            Fixtures.distinct(expectedBody.vertices)
        )
        assert.ok(Fixtures.volume(body) > 0)
    }
})

/**
 * Packs a wedge whose first triangle shows a picture.
 * @param {Uint8Array | undefined} picture Picture bytes, `undefined` for a missing file.
 * @param {string} [fields] Further attributes of the picture.
 * @returns {Uint8Array}
 */
function pictured(picture, fields = '') {
    return Files.pack({
        ...(picture ? { '3D/Textures/Mark.PNG': picture } : {}),
        '3D/3dmodel.model': Files.part(
            `<m:texture2d id="3" path="/3D/Textures/mark.png" contenttype="image/png" ${fields}/>` +
                '<m:texture2dgroup id="4" texid="3"><m:tex2coord u="0" v="0"/>' +
                '<m:tex2coord u="0.25" v="1"/><m:tex2coord u="2" v="0.5"/></m:texture2dgroup>' +
                `<object id="2">${Files.wedgeMesh(['pid="4" p1="0" p2="1" p3="2"'])}</object>`,
            '<item objectid="2"/>'
        )
    })
}

test('pictures of 3MF files lie on the exported faces', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
    const [mesh, rest] = await load(
        pictured(png, 'tilestyleu="mirror" tilestylev="none" filter="nearest"')
    )

    assert.equal(mesh.faces.length, 1)
    assert.equal(rest.faces.length, 3)
    assert.equal(rest.picture, undefined)
    // The corners of the triangle are the origin, the end in y, and that in x.
    assert.deepEqual(
        mesh.vertices.map((vertex) =>
            vertex.map((value) => Math.round(value / MIL_PER_MM))
        ),
        [
            [0, 0, 0],
            [0, 1, 0],
            [3, 0, 0]
        ]
    )
    assert.deepEqual(mesh.picture.coordinates, [
        [0, 1],
        [0.25, 0],
        [2, 0.5]
    ])

    const gltf = PcbAssemblyGltfWriter.write({ meshes: [mesh, rest] })
    const material =
        gltf.materials[gltf.meshes[0].primitives[0].material]
            .pbrMetallicRoughness
    const texture = gltf.textures[material.baseColorTexture.index]

    assert.deepEqual(material.baseColorFactor, [1, 1, 1, 1])
    assert.equal(
        gltf.images[texture.source].uri,
        'data:image/png;base64,' + Buffer.from(png).toString('base64')
    )
    assert.deepEqual(gltf.samplers[texture.sampler], {
        magFilter: 9728,
        minFilter: 9728,
        wrapS: 33648,
        wrapT: 33071
    })
    assert.equal(
        gltf.accessors[gltf.meshes[0].primitives[0].attributes.TEXCOORD_0]
            .count,
        3
    )
    assert.equal(gltf.meshes[1].primitives[0].attributes.TEXCOORD_0, undefined)
})

test('pictures of 3MF files repeat when the file states nothing else', async () => {
    const [mesh] = await load(
        pictured(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))
    )

    assert.match(mesh.picture.uri, /^data:image\/jpeg;base64,/u)
    assert.deepEqual(
        [mesh.picture.wrapS, mesh.picture.wrapT, mesh.picture.isPixelated],
        ['repeat', 'repeat', false]
    )
})

test('missing and unknown pictures of 3MF files leave the faces white', async () => {
    for (const picture of [undefined, new Uint8Array([1, 2, 3, 4])]) {
        const [mesh, ...others] = await load(pictured(picture))

        assert.equal(others.length, 0)
        assert.equal(mesh.faces.length, 4)
        assert.equal(mesh.picture, undefined)
        assert.deepEqual(mesh.color, [1, 1, 1])
    }
})
