import assert from 'node:assert/strict'
import test from 'node:test'

import {
    PcbAssemblyBoardArtwork,
    PcbAssemblyGeometryBuilder,
    PcbAssemblyGltfWriter,
    PcbAssemblyMeshUtils,
    PcbAssemblyPolygonTriangulator,
    PcbAssemblyStepWriter,
    PcbAssemblyWrlWriter
} from '../src/scene3d.mjs'

const MM_PER_MIL = 0.0254
const PICTURES = {
    top: 'data:image/png;base64,dG9w',
    bottom: 'data:image/png;base64,Ym90dG9t'
}

/**
 * Samples an arc around a center.
 * @param {number} radius Radius.
 * @param {number} from Start angle in degrees.
 * @param {number} to End angle in degrees.
 * @returns {number[][]}
 */
function arc(radius, from, to) {
    return Array.from({ length: 25 }, (_entry, index) => {
        const angle = ((from + ((to - from) * index) / 24) * Math.PI) / 180
        return [500 + radius * Math.cos(angle), 500 + radius * Math.sin(angle)]
    })
}

/**
 * Lets an outline start at another corner.
 * @param {number[][]} outline Outline.
 * @param {number} first Index of the new first corner.
 * @returns {number[][]}
 */
function startingAt(outline, first) {
    return [...outline.slice(first), ...outline.slice(0, first)]
}

const ANGLED = [
    [0, 0],
    [1000, 0],
    [1000, 400],
    [400, 400],
    [400, 1000],
    [0, 1000]
]
// The feet of all notches lie on one line, as on many real boards.
const COMB = [
    [0, 0],
    [1000, 0],
    ...[4, 3, 2, 1, 0].flatMap((tooth) => [
        [tooth * 200 + 200, 800],
        [tooth * 200 + 120, 800],
        [tooth * 200 + 120, 200],
        [tooth * 200, 200]
    ])
]
const OUTLINES = {
    'an angled outline': ANGLED,
    'an angled outline that runs clockwise': [...ANGLED].reverse(),
    'a comb': COMB,
    'a comb that starts in a notch': startingAt(COMB, 4),
    'an outline with points on its edges': COMB.flatMap((point, index) => {
        const next = COMB[(index + 1) % COMB.length]
        return [0, 0.25, 0.5].map((part) => [
            point[0] + (next[0] - point[0]) * part,
            point[1] + (next[1] - point[1]) * part
        ])
    }),
    'an outline with a bridge to its window': [
        [0, 0],
        [1000, 0],
        [1000, 1000],
        [0, 1000],
        [0, 500],
        [300, 500],
        [300, 700],
        [700, 700],
        [700, 300],
        [300, 300],
        [300, 500],
        [0, 500]
    ],
    'a ring drawn as one arc': [...arc(500, 0, 360), ...arc(300, 360, 0)],
    'an open ring': [...arc(500, 0, 300), ...arc(420, 300, 0)]
}

/**
 * Computes the area of an outline.
 * @param {number[][]} outline Outline.
 * @returns {number} Positive for a counterclockwise outline.
 */
function signedArea(outline) {
    return outline.reduce((sum, [x, y], index) => {
        const [nextX, nextY] = outline[(index + 1) % outline.length]
        return sum + (x * nextY - nextX * y) / 2
    }, 0)
}

/**
 * Tests whether a point lies inside an outline.
 * @param {number[]} point Point.
 * @param {number[][]} outline Outline.
 * @returns {boolean}
 */
function isInside([x, y], outline) {
    return outline.reduce((inside, [ax, ay], index) => {
        const [bx, by] = outline.at(index - 1)
        return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax
            ? !inside
            : inside
    }, false)
}

/**
 * Asserts that the flat sides of a body fill its outline once, and nothing
 * beside it.
 * @param {number[][][]} triangles Triangles in millimetres or meters, `y` is the height.
 * @param {number[][]} outline Outline in mils.
 * @param {number} unit Length of one mil in the file.
 * @returns {void}
 */
function assertFilled(triangles, outline, unit) {
    const heights = triangles.flat().map((vertex) => vertex[1])
    const area = Math.abs(signedArea(outline))

    for (const [height, sign] of [
        [Math.max(...heights), 1],
        [Math.min(...heights), -1]
    ]) {
        const side = triangles
            .filter((triangle) =>
                triangle.every(
                    (vertex) => Math.abs(vertex[1] - height) < unit / 100
                )
            )
            .map((triangle) =>
                triangle.map(([x, , z]) => [x / unit + 500, 500 - z / unit])
            )
        const areas = side.map((triangle) => signedArea(triangle) * sign)

        assert.ok(Math.abs(sum(areas) / area - 1) < 0.0005)
        assert.ok(Math.abs(sum(areas.map(Math.abs)) / area - 1) < 0.0005)
        for (const [index, triangle] of side.entries()) {
            const center = [0, 1].map(
                (axis) => sum(triangle.map((point) => point[axis])) / 3
            )
            assert.ok(areas[index] < 1 || isInside(center, outline))
        }
    }
}

/**
 * Adds numbers.
 * @param {number[]} values Numbers.
 * @returns {number}
 */
function sum(values) {
    return values.reduce((total, value) => total + value, 0)
}

/**
 * Builds the bodies of a board whose outline, copper, and silkscreen have the
 * same shape.
 * @param {number[][]} outline Outline in mils.
 * @returns {Promise<{ meshes: object[], scene: object }>}
 */
async function buildBoard(outline) {
    const points = outline.map(([x, y]) => ({ x, y }))
    const scene = {
        yAxis: 'up',
        board: {
            widthMil: 1000,
            heightMil: 1000,
            thicknessMil: 60,
            minX: 0,
            minY: 0,
            centerX: 500,
            centerY: 500,
            points
        },
        components: [],
        detail: {
            fills: [{ points }],
            silkscreen: { top: { fills: [{ points }] }, bottom: {} }
        }
    }
    const { meshes } = await PcbAssemblyGeometryBuilder.build(scene, {
        includeModels: false
    })

    assert.equal(meshes.length, 3)
    return { meshes, scene }
}

/**
 * Reads the numbers of a list of tuples.
 * @param {string} text Text.
 * @returns {number[][]}
 */
function tuples(text) {
    return [...text.matchAll(/\(([^()]+)\)/gu)].map((match) =>
        match[1].split(',').map(Number)
    )
}

/**
 * Reads a WRL body as a program does that expects convex faces.
 * @param {string} text WRL text.
 * @returns {number[][][]}
 */
function readWrl(text) {
    assert.doesNotMatch(text, /convex/u)
    const points = text
        .match(/point \[([^\]]*)\]/u)[1]
        .split(',')
        .map((point) => point.trim().split(/\s+/u).map(Number))

    return text
        .match(/coordIndex \[([^\]]*)\]/u)[1]
        .split('-1,')
        .map((face) => face.trim().split(/\s+/u).filter(Boolean).map(Number))
        .flatMap((face) =>
            face
                .slice(1, -1)
                .map((corner, index) => [face[0], corner, face[index + 2]])
        )
        .map((triangle) => triangle.map((index) => points[index]))
}

/**
 * Reads the triangles of a GLTF file.
 * @param {object} gltf GLTF document.
 * @param {string} [picture] Reads only faces with this picture.
 * @returns {number[][][]}
 */
function readGltf(gltf, picture = undefined) {
    const buffer = Buffer.from(gltf.buffers[0].uri.split(',')[1], 'base64')
    const read = (index, width, size) => {
        const accessor = gltf.accessors[index]
        const start = gltf.bufferViews[accessor.bufferView].byteOffset || 0
        return Array.from(
            { length: accessor.count * width },
            (_entry, place) =>
                size === 'float'
                    ? buffer.readFloatLE(start + place * 4)
                    : buffer.readUInt32LE(start + place * 4)
        )
    }

    return gltf.meshes
        .flatMap((mesh) => mesh.primitives)
        .filter((primitive) => {
            const texture =
                gltf.materials[primitive.material].pbrMetallicRoughness
                    ?.baseColorTexture
            const image = gltf.textures?.[texture?.index]?.source
            return !picture || gltf.images?.[image]?.uri === picture
        })
        .flatMap((primitive) => {
            const places = read(primitive.attributes.POSITION, 3, 'float')
            const corners = read(primitive.indices, 1, 'index').map((index) =>
                places.slice(index * 3, index * 3 + 3)
            )
            return corners.flatMap((_corner, index) =>
                index % 3 ? [] : [corners.slice(index, index + 3)]
            )
        })
}

/**
 * Reads the first body of a STEP file that holds triangles.
 * @param {string} text STEP text.
 * @returns {number[][][]}
 */
function readStepTriangles(text) {
    const points = tuples(
        text.match(/COORDINATES_LIST\('',\d+,\(([\s\S]*?)\)\);/u)[1]
    )
    const triangles = tuples(
        text
            .match(/TRIANGULATED_SURFACE_SET\(([\s\S]*?)\)\);/u)[1]
            .replace(/^.*?\(\),\(\),\(/u, '')
    )
    return triangles.map((triangle) =>
        triangle.map((index) => points[index - 1])
    )
}

/**
 * Reads the faces of the solids in a STEP file.
 * @param {string} text STEP text.
 * @returns {{ loops: number[][][], normal: number[] }[]} The outline comes first, then the edges of holes.
 */
function readStepFaces(text) {
    const entities = new Map(
        [...text.matchAll(/#(\d+)=([^;]*);/gu)].map((match) => [
            match[1],
            match[2]
        ])
    )
    const references = (id) =>
        [...entities.get(id).matchAll(/#(\d+)/gu)].map((match) => match[1])
    const numbers = (id) => tuples(entities.get(id).replace(/^\w+/u, ''))[0]
    const readLoop = (bound) =>
        references(references(bound)[0]).map((oriented) => {
            const [start, end] = references(references(oriented)[0])
            const isForward = entities.get(oriented).endsWith('.T.)')
            return numbers(references(isForward ? start : end)[0])
        })

    return [...entities]
        .filter(([, body]) => body.startsWith('ADVANCED_FACE'))
        .map(([id]) => {
            const bounds = references(id)
            const [axis] = references(bounds.pop())
            return {
                normal: numbers(references(axis)[1]),
                loops: bounds.map(readLoop)
            }
        })
}

for (const [name, outline] of Object.entries(OUTLINES)) {
    test('Exported files fill ' + name + ' and nothing beside it', async () => {
        const { meshes } = await buildBoard(outline)
        const fillers = Array.from({ length: 513 }, (_entry, index) =>
            PcbAssemblyMeshUtils.box('filler-' + index, { x: index * 10 })
        )

        for (const mesh of meshes) {
            assertFilled(
                readWrl(PcbAssemblyWrlWriter.write({ meshes: [mesh] })),
                outline,
                MM_PER_MIL
            )
            assertFilled(
                readGltf(PcbAssemblyGltfWriter.write({ meshes: [mesh] })),
                outline,
                MM_PER_MIL / 1000
            )
            assertFilled(
                readStepTriangles(
                    PcbAssemblyStepWriter.write({ meshes: [mesh, ...fillers] })
                ),
                outline,
                MM_PER_MIL
            )
        }
    })

    test('STEP solids keep one face per side for ' + name, async () => {
        const { meshes } = await buildBoard(outline)

        for (const mesh of meshes) {
            const text = PcbAssemblyStepWriter.write({ meshes: [mesh] })
            const faces = readStepFaces(text)
            const sides = faces.filter(
                ({ normal }) => Math.abs(normal[1]) > 0.5
            )

            assert.match(text, /MANIFOLD_SOLID_BREP/u)
            assert.equal(sides.length, 2)
            for (const { loops, normal } of faces) {
                loops.forEach((loop, index) => {
                    const direction =
                        PcbAssemblyPolygonTriangulator.normal(loop)
                    const agreement = sum(
                        direction.map((value, axis) => value * normal[axis])
                    )
                    // The edges of holes run the other way round.
                    assert.ok(
                        agreement * (index ? -1 : 1) > 0.999,
                        'plane against its loop'
                    )
                })
            }
            for (const { loops } of sides) {
                const area = sum(
                    loops.map((loop) =>
                        signedArea(
                            loop.map(([x, , z]) => [
                                x / MM_PER_MIL,
                                z / MM_PER_MIL
                            ])
                        )
                    )
                )
                const expected = signedArea(outline)
                assert.ok(Math.abs(Math.abs(area / expected) - 1) < 0.0005)
            }
        }
    })

    test('The pictures of a board cover ' + name, async () => {
        const { meshes, scene } = await buildBoard(outline)
        const gltf = PcbAssemblyGltfWriter.write({
            meshes: PcbAssemblyBoardArtwork.apply(meshes, scene, PICTURES)
        })

        for (const [side, sign] of [
            ['top', 1],
            ['bottom', -1]
        ]) {
            const area = sum(
                readGltf(gltf, PICTURES[side]).map((triangle) =>
                    signedArea(
                        triangle.map(([x, , z]) => [
                            (x * 1000) / MM_PER_MIL,
                            (-z * 1000) / MM_PER_MIL
                        ])
                    )
                )
            )
            const expected = Math.abs(signedArea(outline)) * sign
            assert.ok(Math.abs(area / expected - 1) < 0.0005, side)
        }
    })

    test('Triangles leave no open edge along ' + name, () => {
        const { faces, vertices } = PcbAssemblyMeshUtils.prism(
            'body',
            outline,
            0,
            10
        )
        const edges = new Map()
        for (const triangle of faces.flatMap((face) =>
            PcbAssemblyPolygonTriangulator.triangulateFace(face, vertices)
        )) {
            assert.notDeepEqual(
                PcbAssemblyPolygonTriangulator.normal(
                    triangle.map((index) => vertices[index])
                ),
                [0, 0, 0]
            )
            triangle.forEach((from, corner) => {
                const to = triangle[(corner + 1) % 3]
                const key = [from, to].sort((a, b) => a - b).join()
                edges.set(key, (edges.get(key) || 0) + Math.sign(to - from))
            })
        }

        assert.deepEqual(
            [...edges].filter(([, balance]) => balance !== 0),
            []
        )
    })
}

test('Convex faces stay whole in WRL files', () => {
    const text = PcbAssemblyWrlWriter.write({
        meshes: [
            PcbAssemblyMeshUtils.cylinder('disc', { radius: 50, segments: 24 })
        ]
    })
    const corners = text
        .match(/coordIndex \[([^\]]*)\]/u)[1]
        .split('-1,')
        .map((face) => face.trim().split(/\s+/u).filter(Boolean).length)
        .filter(Boolean)

    assert.deepEqual(corners, [24, 24, ...Array(24).fill(4)])
})

test('PcbAssemblyPolygonTriangulator splits faces in every plane', () => {
    for (const place of [
        ([x, y]) => [x, y, 7],
        ([x, y]) => [7, x, y],
        ([x, y]) => [y, 7, x],
        ([x, y]) => [x, y, x + y]
    ]) {
        for (const outline of [COMB, [...COMB].reverse()]) {
            const vertices = outline.map(place)
            const direction = PcbAssemblyPolygonTriangulator.normal(vertices)
            const triangles = PcbAssemblyPolygonTriangulator.triangulateFace(
                [...vertices.keys()],
                vertices
            )

            assert.equal(triangles.length, outline.length - 2)
            for (const triangle of triangles) {
                const normal = PcbAssemblyPolygonTriangulator.normal(
                    triangle.map((index) => vertices[index])
                )
                normal.forEach((value, axis) =>
                    assert.ok(Math.abs(value - direction[axis]) < 1e-9)
                )
            }
        }
    }
})

test('PcbAssemblyPolygonTriangulator keeps a face whose halves cancel out', () => {
    const vertices = [
        [0, 0, 5],
        [100, 100, 5],
        [100, 0, 5],
        [0, 100, 5]
    ]

    assert.ok(
        PcbAssemblyPolygonTriangulator.triangulateFace([0, 1, 2, 3], vertices)
            .length > 0
    )
})
