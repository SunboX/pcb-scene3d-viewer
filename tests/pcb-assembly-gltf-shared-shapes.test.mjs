import assert from 'node:assert/strict'
import test from 'node:test'
import {
    PcbAssemblyGltfValidator,
    PcbAssemblyGltfWriter,
    PcbAssemblyMeshUtils
} from '../src/scene3d.mjs'
import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'

const COPPER = [0.7, 0.4, 0.1]
const MIL_TO_METERS = 0.0000254
const PICTURE =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

/**
 * Builds a flat body with eight corners.
 * @param {number} x Middle.
 * @param {number} y Middle.
 * @param {object} [fields] Fields that differ.
 * @param {number} [width] Width.
 * @returns {object}
 */
function plate(x, y, fields = {}, width = 40) {
    const [halfWidth, halfHeight] = [width / 2, 10.1]
    return {
        ...PcbAssemblyMeshUtils.prism(
            'plate-' + x + '-' + y,
            [
                [x - halfWidth, y - halfHeight],
                [x + halfWidth, y - halfHeight],
                [x + halfWidth, y + halfHeight],
                [x - halfWidth, y + halfHeight]
            ],
            30,
            2.2,
            COPPER
        ),
        ...fields
    }
}

/**
 * Writes meshes as a file that other programs could read.
 * @param {object[]} meshes Meshes.
 * @returns {object} GLTF document.
 */
function write(meshes) {
    const bytes = PcbAssemblyGltfWriter.write({ meshes, format: 'glb' })
    assert.deepEqual(PcbAssemblyGltfValidator.validate(bytes), [])
    return PcbAssemblyGltfWriter.write({ meshes, format: 'gltf' })
}

/**
 * Lists the triangles of every node as they lie in the scene.
 * @param {object} gltf GLTF document.
 * @returns {number[][]} Coordinates in meters by node.
 */
function placedCorners(gltf) {
    const [, base64] = gltf.buffers[0].uri.split(',')
    const bytes = Buffer.from(base64, 'base64')
    return gltf.nodes.map(({ mesh, translation = [0, 0, 0] }) =>
        gltf.meshes[mesh].primitives.flatMap(({ attributes }) => {
            const accessor = gltf.accessors[attributes.POSITION]
            const { byteOffset } = gltf.bufferViews[accessor.bufferView]
            return Array.from(
                { length: accessor.count * 3 },
                (_, index) =>
                    bytes.readFloatLE(byteOffset + index * 4) +
                    translation[index % 3]
            )
        })
    )
}

/**
 * Asserts that every mesh lies where it would lie in a file of its own.
 * @param {object[]} meshes Meshes.
 * @returns {object} GLTF document with all of them.
 */
function assertPlaces(meshes) {
    const gltf = write(meshes)
    assert.deepEqual(
        gltf.nodes.map(({ name }) => name),
        meshes.map(({ name }) => name)
    )
    placedCorners(gltf).forEach((corners, index) => {
        const [expected] = placedCorners(write([meshes[index]]))
        assert.equal(corners.length, expected.length)
        corners.forEach((value, place) =>
            // A twentieth of a micrometer.
            assert.ok(Math.abs(value - expected[place]) < 5e-8)
        )
    })
    return gltf
}

test('meshes of equal shape share their triangles and state their places', () => {
    const meshes = [
        plate(0, 0),
        plate(500, 0),
        plate(-1234.5678, 987.654321),
        // The sums of these numbers are rounded in another way.
        plate(0.1 + 0.2, 1 / 3),
        plate(0, 0)
    ]
    meshes[4].name = 'the-same-place'
    const gltf = assertPlaces(meshes)

    assert.equal(gltf.meshes.length, 1)
    assert.equal(gltf.accessors.length, 3)
    assert.deepEqual(gltf.nodes[1].translation, [
        Number((500 * MIL_TO_METERS).toFixed(9)),
        0,
        0
    ])
    // The board counts `y` to the north, the file counts `z` to the south.
    assert.ok(gltf.nodes[2].translation[2] < 0)
    for (const index of [0, 4]) {
        assert.equal('translation' in gltf.nodes[index], false)
    }
})

test('the height counts as part of the place of a shape', () => {
    const bottom = plate(0, 0)
    bottom.vertices = bottom.vertices.map(([x, y, z]) => [x, y, z - 60])
    const gltf = assertPlaces([plate(0, 0), bottom])
    assert.equal(gltf.meshes.length, 1)
    assert.ok(
        Math.abs(gltf.nodes[1].translation[1] + 60 * MIL_TO_METERS) < 1e-9
    )
})

test('meshes that differ in shape or look keep triangles of their own', () => {
    const turned = plate(0, 0)
    turned.vertices = turned.vertices.map(([x, y, z]) => [-y, x, z])
    const reversed = plate(0, 0)
    reversed.faces = reversed.faces.map((face) => [...face].reverse())
    const shades = (value) => ({
        vertexColors: plate(0, 0).vertices.map(() => [value, 1, 1, 1])
    })
    const gltf = assertPlaces([
        plate(0, 0),
        plate(100, 0, {}, 40.01),
        turned,
        reversed,
        plate(200, 0, { color: [0.1, 0.4, 0.1] }),
        plate(300, 0, { opacity: 0.5 }),
        plate(400, 0, { material: { name: 'gold' } }),
        plate(500, 0, shades(0.5)),
        plate(600, 0, shades(0.6))
    ])
    assert.equal(gltf.meshes.length, 9)

    const pairs = [
        [plate(0, 0, shades(0.5)), plate(9, 0, shades(0.5))],
        [
            plate(0, 0, { material: { name: 'gold' } }),
            plate(9, 0, { material: { name: 'gold' } })
        ]
    ]
    for (const pair of pairs) {
        assert.equal(assertPlaces(pair).meshes.length, 1)
    }
})

test('the picture of a board belongs to the place of the board', () => {
    const texture = {
        top: PICTURE,
        bounds: { minX: -20, maxX: 200, minY: -20, maxY: 20 }
    }
    const pictures = (x) => plate(x, 0, { texture })
    assert.equal(assertPlaces([pictures(0), pictures(90)]).meshes.length, 2)
    assert.equal(assertPlaces([pictures(0), pictures(0)]).meshes.length, 1)

    // The picture of a model lies on the model wherever that stands.
    const picture = {
        uri: PICTURE,
        coordinates: plate(0, 0).vertices.map(([x], index) => [
            (x + 20) / 40,
            index % 2
        ])
    }
    const model = (x) => plate(x, 0, { picture: { ...picture } })
    assert.equal(assertPlaces([model(0), model(90)]).meshes.length, 1)
})

test('files of boards with many equal pads stay small', async () => {
    const createScene = (count) => ({
        board: { widthMil: 3000, heightMil: 3000, thicknessMil: 60 },
        detail: {
            pads: Array.from({ length: count }, (_, index) => ({
                x: (index % 30) * 71.3,
                y: Math.floor(index / 30) * 53.7,
                sizeTopX: 40,
                sizeTopY: 24,
                hasRoundedRect: true,
                cornerRadiusTop: 6
            }))
        }
    })
    const size = async (count) => {
        const { meshes } = await PcbAssemblyGeometryBuilder.build(
            createScene(count)
        )
        assert.equal(meshes.length, count + 1)
        return PcbAssemblyGltfWriter.write({ meshes, format: 'glb' }).length
    }
    const [few, many] = await Promise.all([size(1), size(601)])
    // Each pad only adds its name and place.
    assert.ok((many - few) / 600 < 150)
})

test('meshes without any corner or face are left out', () => {
    const gltf = write([
        plate(0, 0),
        { name: 'nothing' },
        { name: 'no faces', vertices: [[0, 0, 0]], faces: [] },
        { name: 'no corners', vertices: [], faces: [[0, 1, 2]] }
    ])
    assert.equal(gltf.nodes.length, 1)
})
