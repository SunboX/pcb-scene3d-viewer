import assert from 'node:assert/strict'
import test from 'node:test'
import { ReadStepFile } from 'trislate/src/index.mjs'

import { PcbAssemblyFlatFaces } from '../src/PcbAssemblyFlatFaces.mjs'
import { PcbAssemblyMeshUtils } from '../src/PcbAssemblyMeshUtils.mjs'
import { PcbAssemblyStepWriter } from '../src/PcbAssemblyStepWriter.mjs'
import { ExportedBoardFixtures } from './helpers/ExportedBoardFixtures.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const MM_PER_MIL = 0.0254

/**
 * Turns the points of a ring into pairs of coordinates.
 * @param {{ x: number, y: number }[]} ring Ring.
 * @returns {number[][]}
 */
function pairs(ring) {
    return ring.map(({ x, y }) => [x, y])
}

/**
 * Joins the faces of a body whose corners may repeat.
 * @param {{ vertices: number[][], faces: number[][] }} mesh Body.
 * @returns {{ rings: number[][][], flat: number[][][], walls: number[][][] }} All faces, those seen from above and below, and the others.
 */
function join({ vertices, faces }) {
    const first = new Map()
    const corners = vertices.map((vertex, index) => {
        const key = vertex.map((value) => value.toFixed(6)).join()
        if (!first.has(key)) first.set(key, index)
        return first.get(key)
    })
    const rings = PcbAssemblyFlatFaces.join(
        faces.map((face) => face.map((index) => corners[index])),
        vertices
    )
    const isFlat = ([outline]) =>
        outline.every(
            (corner) => vertices[corner][2] === vertices[outline[0]][2]
        )
    return {
        rings,
        flat: rings.filter(isFlat),
        walls: rings.filter((face) => !isFlat(face))
    }
}

/**
 * Tells whether faces use every edge once in each direction.
 * @param {number[][][]} faces Rings of corners per face.
 * @returns {boolean}
 */
function isClosed(faces) {
    const edges = faces
        .flat()
        .flatMap((ring) =>
            ring.map(
                (from, index) => from + ' ' + ring[(index + 1) % ring.length]
            )
        )
    const known = new Set(edges)
    return (
        known.size === edges.length &&
        edges.every((edge) => known.has(edge.split(' ').reverse().join(' ')))
    )
}

/**
 * Builds a square plate with holes.
 * @param {{ x: number, y: number }[][]} holes Holes.
 * @returns {{ vertices: number[][], faces: number[][] }}
 */
function plate(holes) {
    return PcbAssemblyMeshUtils.prismWithHoles(
        'plate',
        pairs(PolygonFixtures.rectangle(0, 0, 100, 100)),
        holes.map(pairs),
        0,
        10
    )
}

test('A plate with holes has one face above and one below', () => {
    const holes = [
        PolygonFixtures.circle(30, 30, 10, 24),
        PolygonFixtures.rectangle(60, 60, 80, 70)
    ]
    const { rings, flat, walls } = join(plate(holes))

    assert.equal(flat.length, 2)
    for (const [outline, ...edges] of flat) {
        assert.ok(outline.every((corner) => corner % 32 < 4))
        assert.deepEqual(edges.map((ring) => ring.length).sort(), [24, 4])
    }
    assert.equal(walls.length, 4 + 24 + 4)
    assert.ok(isClosed(rings))
})

test('A slit without a width becomes the edge of a hole', () => {
    const hole = PolygonFixtures.circle(50, 50, 20, 12)
    const outline = [
        ...pairs(PolygonFixtures.rectangle(0, 0, 100, 100)),
        [0, 50],
        // Around the hole the other way, from its leftmost corner back to it.
        ...pairs(
            Array.from({ length: 13 }, (_, step) => hole[(18 - step) % 12])
        ),
        [0, 50]
    ]
    const slit = PcbAssemblyMeshUtils.prism('slit', outline, 0, 10)
    const { rings, flat, walls } = join(slit)

    assert.deepEqual(
        flat.map((face) => face.map((ring) => ring.length)),
        [
            [5, 12],
            [5, 12]
        ]
    )
    // Both halves of the left side lie in one plane. The slit has no walls.
    assert.equal(walls.length, 4 + 12)
    assert.ok(isClosed(rings))
})

test('Holes that touch each other in a corner leave the triangles', () => {
    const mesh = plate([
        PolygonFixtures.rectangle(30, 30, 50, 50),
        PolygonFixtures.rectangle(50, 50, 70, 70)
    ])
    const { rings, flat } = join(mesh)

    assert.equal(rings.length, mesh.faces.length)
    assert.ok(flat.length > 2)
    assert.ok(rings.every((face) => face.length === 1))
})

test('Only faces that look the same way are joined', () => {
    const box = PcbAssemblyMeshUtils.box('box', {
        width: 10,
        depth: 20,
        height: 30
    })
    assert.deepEqual(
        join(box).rings,
        box.faces.map((face) => [face])
    )

    // Two triangles of a sheet, folded by a little and by a half turn.
    const points = [
        [0, 0, 0],
        [10, 0, 0],
        [0, 10, 0],
        [10, 10, 0]
    ]
    const joined = (corner) =>
        PcbAssemblyFlatFaces.join(
            [
                [0, 1, 2],
                [2, 1, 3]
            ],
            [...points.slice(0, 3), corner]
        ).length
    assert.equal(joined([10, 10, 0]), 1)
    assert.equal(joined([10, 10, 0.01]), 2)
    assert.equal(joined([1, 1, 0]), 2)
})

test('STEP solids of boards hold every hole as an edge of a flat face', async () => {
    const places = Array.from({ length: 20 }, (_, index) => ({
        x: (index % 5) * 200 - 400,
        y: Math.floor(index / 5) * 200 - 300
    }))
    const area = { points: PolygonFixtures.rectangle(-560, -410, 560, 410) }
    const { meshes } = await ExportedBoardFixtures.build({
        fills: [
            { ...area, layerId: 1 },
            { ...area, layerId: 32 }
        ],
        vias: places.map((place) => ({
            ...place,
            diameter: 40,
            holeDiameter: 20
        }))
    })
    const text = PcbAssemblyStepWriter.write({ meshes })
    const count = (type) => text.split(type + '(').length - 1

    // Triangles would be read as surfaces, which CAD programs cannot measure.
    assert.equal(count('MANIFOLD_SOLID_BREP'), meshes.length)
    assert.equal(count('TRIANGULATED_SURFACE_SET'), 0)
    // The board, both areas, and the rings of the vias.
    assert.equal(count('FACE_BOUND'), 2 * (3 + 1) * places.length)

    const result = await ReadStepFile(new TextEncoder().encode(text), {
        linearUnit: 'millimeter'
    })
    assert.equal(result.success, true)
    const bodies = result.meshes.map(({ attributes, index }) => {
        const { array } = attributes.position
        const corners = Array.from({ length: array.length / 3 }, (_, corner) =>
            array.slice(corner * 3, corner * 3 + 3)
        )
        const faces = Array.from(
            { length: index.array.length / 3 },
            (_, face) => index.array.slice(face * 3, face * 3 + 3)
        )
        // STEP files count Z towards the front.
        return {
            vertices: corners.map(([x, y, z]) => [
                x / MM_PER_MIL,
                -z / MM_PER_MIL,
                y / MM_PER_MIL
            ]),
            faces: faces.map((face) => [...face])
        }
    })
    for (const side of ['top', 'bottom']) {
        const covers = bodies.map((body) =>
            ExportedBoardFixtures.coverage([body], side)
        )
        for (const { x, y } of places) {
            assert.ok(!covers.some((covered) => covered(x + 3, y + 2)))
            assert.ok(covers.some((covered) => covered(x + 15, y + 2)))
            assert.ok(covers.some((covered) => covered(x + 60, y + 50)))
        }
    }
})
