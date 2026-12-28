import assert from 'node:assert/strict'
import test from 'node:test'
import { ReadStepFile } from 'trislate/src/index.mjs'
import { PcbAssemblyMeshUtils, PcbAssemblyStepWriter } from '../src/scene3d.mjs'

/**
 * Builds a simple closed board mesh for STEP writer tests.
 * @returns {{ name: string, vertices: number[][], faces: number[][] }}
 */
function createBoxMesh() {
    return PcbAssemblyMeshUtils.box('board', {
        width: 100,
        depth: 80,
        height: 10,
        color: [0.05, 0.32, 0.18]
    })
}

/**
 * Builds the source points for a notched board outline.
 * @returns {number[][]}
 */
function createNotchedBoardPoints() {
    return [
        [0, 0],
        [100, 0],
        [100, 100],
        [60, 100],
        [60, 40],
        [40, 40],
        [40, 100],
        [0, 100]
    ]
}

/**
 * Builds a notched board outline that fan triangulation cannot fill correctly.
 * @returns {{ name: string, vertices: number[][], faces: number[][] }}
 */
function createNotchedBoardMesh() {
    return PcbAssemblyMeshUtils.prism(
        'notched-board',
        createNotchedBoardPoints(),
        0,
        10,
        [0.05, 0.32, 0.18]
    )
}

/**
 * Adds enough tiny meshes to force AP242 tessellated STEP output.
 * @param {object} firstMesh Mesh that should remain first in the export.
 * @returns {object[]}
 */
function forceTessellatedMeshes(firstMesh) {
    return [
        firstMesh,
        ...Array.from({ length: 513 }, (_entry, index) => {
            const mesh = PcbAssemblyMeshUtils.box('dummy-' + index, {
                x: index * 2,
                width: 0.5,
                depth: 0.5,
                height: 0.5
            })
            return mesh
        })
    ]
}

/**
 * Extracts the first tessellated surface set for a named mesh.
 * @param {string} stepText STEP output.
 * @param {string} meshName Mesh name.
 * @returns {{ coordinates: number[][], triangles: number[][] }}
 */
function extractTessellatedSurface(stepText, meshName) {
    const escapedName = meshName.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
    const pattern = new RegExp(
        "#\\d+=COORDINATES_LIST\\('',\\d+,\\(([\\s\\S]*?)\\)\\);\\n" +
            "#\\d+=TRIANGULATED_SURFACE_SET\\('" +
            escapedName +
            "',#\\d+,\\d+,\\(\\),\\(\\),\\(([\\s\\S]*?)\\)\\);",
        'u'
    )
    const match = stepText.match(pattern)

    assert.ok(match, 'Expected tessellated surface set for ' + meshName)
    return {
        coordinates: parseTupleList(match[1]),
        triangles: parseTupleList(match[2]).map((tuple) =>
            tuple.map((value) => Number(value) - 1)
        )
    }
}

/**
 * Parses STEP tuple lists into numeric arrays.
 * @param {string} text Tuple source.
 * @returns {number[][]}
 */
function parseTupleList(text) {
    return [...String(text || '').matchAll(/\(([-+0-9.Ee,\s]+)\)/gu)].map(
        (match) => match[1].split(',').map(Number)
    )
}

/**
 * Finds planar triangle centroids that fall outside the source board polygon.
 * @param {{ coordinates: number[][], triangles: number[][] }} surface Tessellated surface.
 * @param {number[][]} boardPolygon Source board polygon in exported coordinates.
 * @returns {number[][]}
 */
function outsideBoardTriangleCentroids(surface, boardPolygon) {
    const zValues = surface.coordinates.map((point) => point[1])
    const boardZ = Math.min(...zValues)

    return surface.triangles
        .filter((triangle) =>
            triangle.every(
                (index) =>
                    Math.abs(surface.coordinates[index][1] - boardZ) < 0.000001
            )
        )
        .map((triangle) => {
            const points = triangle.map((index) => surface.coordinates[index])
            return [
                points.reduce((sum, point) => sum + point[0], 0) / 3,
                points.reduce((sum, point) => sum + point[2], 0) / 3
            ]
        })
        .filter((point) => !isPointInPolygon(point, boardPolygon))
}

/**
 * Tests whether a point is inside a polygon.
 * @param {number[]} point Candidate point.
 * @param {number[][]} polygon Polygon points.
 * @returns {boolean}
 */
function isPointInPolygon(point, polygon) {
    let inside = false

    for (
        let index = 0, previous = polygon.length - 1;
        index < polygon.length;
        previous = index, index += 1
    ) {
        const currentPoint = polygon[index]
        const previousPoint = polygon[previous]
        const crosses =
            currentPoint[1] > point[1] !== previousPoint[1] > point[1]
        const xAtY =
            ((previousPoint[0] - currentPoint[0]) *
                (point[1] - currentPoint[1])) /
                (previousPoint[1] - currentPoint[1]) +
            currentPoint[0]

        if (crosses && point[0] < xAtY) {
            inside = !inside
        }
    }

    return inside
}

test('PcbAssemblyStepWriter writes displayable surface-backed B-rep topology', () => {
    const stepText = PcbAssemblyStepWriter.write({
        name: 'fake-board',
        meshes: [createBoxMesh()]
    })

    assert.match(stepText, /ADVANCED_BREP_SHAPE_REPRESENTATION\('/)
    assert.match(stepText, /MANIFOLD_SOLID_BREP\('board'/)
    assert.match(stepText, /ADVANCED_FACE\('/)
    assert.match(stepText, /PLANE\('/)
    assert.match(stepText, /EDGE_LOOP\('/)
    assert.match(stepText, /ORIENTED_EDGE\('/)
    assert.match(stepText, /EDGE_CURVE\('/)
    assert.match(stepText, /COLOUR_RGB\('',0\.247801,0\.601243,0\.461356\)/)
    assert.match(stepText, /STYLED_ITEM\('',\(#\d+\),#\d+\)/)
    assert.doesNotMatch(stepText, /FACETED_BREP\('/)
    assert.doesNotMatch(stepText, /#[0-9]+=FACE\('/)
    assert.doesNotMatch(stepText, /POLY_LOOP\('/)
})

test('PcbAssemblyStepWriter exports PCB thickness on the top-bottom axis', () => {
    const stepText = PcbAssemblyStepWriter.write({
        name: 'fake-board',
        meshes: [createBoxMesh()]
    })
    const points = [...stepText.matchAll(/CARTESIAN_POINT\('',\(([^)]*)\)\)/g)]
        .map((match) => match[1].split(',').map(Number))
        .filter((point) => point.length === 3)
    const spans = [0, 1, 2].map((axis) => {
        const values = points.map((point) => point[axis])
        return Math.max(...values) - Math.min(...values)
    })

    assert.equal(Number(spans[0].toFixed(3)), 2.54)
    assert.equal(Number(spans[1].toFixed(3)), 0.254)
    assert.equal(Number(spans[2].toFixed(3)), 2.032)
})

test('PcbAssemblyStepWriter uses compact tessellated STEP for dense detail', () => {
    const meshes = Array.from({ length: 1200 }, (_entry, index) => {
        const mesh = createBoxMesh()
        return {
            ...mesh,
            name: 'dense-copper-' + (index + 1),
            vertices: mesh.vertices.map((vertex) => [
                vertex[0] + index * 12,
                vertex[1],
                vertex[2]
            ])
        }
    })
    const stepText = PcbAssemblyStepWriter.write({
        name: 'dense-fake-board',
        meshes
    })

    assert.match(stepText, /AP242_MANAGED_MODEL_BASED_3D_ENGINEERING_MIM_LF/)
    assert.match(stepText, /TESSELLATED_SHAPE_REPRESENTATION\('/)
    assert.match(stepText, /TRIANGULATED_SURFACE_SET\('/)
    assert.match(stepText, /COLOUR_RGB\('',0\.247801,0\.601243,0\.461356\)/)
    assert.match(stepText, /STYLED_ITEM\('',\(#\d+\),#\d+\)/)
    assert.doesNotMatch(stepText, /MANIFOLD_SOLID_BREP\('/)
    assert.ok(stepText.length < 2_500_000)
})

test('PcbAssemblyStepWriter writes mesh colors as display sRGB values', () => {
    const stepText = PcbAssemblyStepWriter.write({
        name: 'colored-package',
        meshes: [
            PcbAssemblyMeshUtils.box('gold-body', {
                width: 10,
                depth: 10,
                height: 10,
                color: [0.95, 0.63, 0.22]
            })
        ]
    })

    assert.match(stepText, /COLOUR_RGB\('',0\.977692,0\.815251,0\.506386\)/)
    assert.doesNotMatch(stepText, /COLOUR_RGB\('',0\.95,0\.63,0\.22\)/)
})

test('PcbAssemblyStepWriter tessellates concave board outlines without fill chords', () => {
    const stepText = PcbAssemblyStepWriter.write({
        name: 'dense-notched-board',
        meshes: forceTessellatedMeshes(createNotchedBoardMesh())
    })
    const surface = extractTessellatedSurface(stepText, 'notched-board')
    const boardPolygon = createNotchedBoardPoints().map((point) => [
        point[0] * 0.0254,
        -point[1] * 0.0254
    ])

    assert.deepEqual(outsideBoardTriangleCentroids(surface, boardPolygon), [])
})

test('PcbAssemblyStepWriter output imports through the installed STEP importer', async () => {
    const mesh = PcbAssemblyMeshUtils.cylinder('board', {
        radius: 50,
        height: 10,
        segments: 16
    })
    const stepText = PcbAssemblyStepWriter.write({
        name: 'fake-board',
        meshes: [mesh]
    })
    const result = await ReadStepFile(new TextEncoder().encode(stepText), {
        linearUnit: 'inch'
    })

    assert.equal(result.success, true)
    assert.equal(result.meshes.length, 1)
    const { array } = result.meshes[0].attributes.position
    // A cylinder stands on the Y axis. The scene counts in mils, and the
    // importer was asked for inches.
    const expected = [0.1, 0.01, 0.1]
    expected.forEach((extent, axis) => {
        const values = array.filter((_, index) => index % 3 === axis)
        assert.ok(
            Math.abs(Math.max(...values) - Math.min(...values) - extent) < 1e-6
        )
    })
})

test('PcbAssemblyStepWriter output of dense boards imports with every part in its color', async () => {
    const stepText = PcbAssemblyStepWriter.write({
        name: 'dense-board',
        meshes: forceTessellatedMeshes(createBoxMesh())
    })
    const result = await ReadStepFile(new TextEncoder().encode(stepText), {
        linearUnit: 'inch'
    })

    assert.match(stepText, /TRIANGULATED_SURFACE_SET/)
    assert.equal(result.success, true)
    // Each part is one face of 12 triangles in a single mesh.
    const [mesh] = result.meshes
    assert.equal(result.meshes.length, 1)
    assert.deepEqual(
        mesh.brep_faces.map((face) => [face.first, face.last]),
        Array.from({ length: 514 }, (_entry, index) => [
            index * 12,
            index * 12 + 11
        ])
    )
    createBoxMesh().color.forEach((value, channel) => {
        assert.ok(Math.abs(mesh.brep_faces[0].color[channel] - value) < 1e-5)
    })
    const { array } = mesh.attributes.position
    const board = array.slice(0, 8 * 3)
    const extents = [0, 1, 2].map((axis) => {
        const values = board.filter((_value, index) => index % 3 === axis)
        return Math.max(...values) - Math.min(...values)
    })
    assert.deepEqual(
        extents.map((extent) => Number(extent.toFixed(6))),
        [0.1, 0.01, 0.08]
    )
})

test('PcbAssemblyStepWriter follows the clear text encoding of ISO 10303-21', () => {
    const parts = Array.from({ length: 200 }, (_, index) =>
        PcbAssemblyMeshUtils.cylinder('part-' + index, {
            x: index * 100,
            radius: 40,
            height: 20
        })
    )
    for (const meshes of [parts.slice(0, 2), parts]) {
        const step = PcbAssemblyStepWriter.write({ name: 'syntax', meshes })
        const entities = [...step.matchAll(/^#\d+\s*=\s*(.*);$/gmu)].map(
            (match) => match[1]
        )
        const reals = entities.filter((entity) =>
            /^(?:CARTESIAN_POINT|DIRECTION|COLOUR_RGB)\(/u.test(entity)
        )
        const complex = entities.filter((entity) => entity.startsWith('('))

        assert.ok(reals.length)
        for (const entity of reals) {
            const values = entity
                .slice(entity.indexOf("',") + 2)
                .match(/[-+]?[\d.]+(?:E[-+]?\d+)?/gu)
            assert.ok(
                values.every((value) => value.includes('.')),
                entity
            )
        }
        // An entity of several types stands in brackets, its types in order.
        assert.equal(complex.length, 4)
        for (const entity of complex) {
            const types = entity.match(/[A-Z_]+(?=\()/gu)
            const outer = types.filter((type) => !/_MEASURE$/u.test(type))
            assert.deepEqual(outer, [...outer].sort())
            assert.ok(entity.endsWith('))'))
        }
        assert.ok(
            entities.every((entity) =>
                /^(?:\(|[A-Z_0-9]+\(.*\)$)/u.test(entity)
            )
        )
    }
})

test('a producer changes only the STEP header and is escaped as STEP text', () => {
    const assembly = { name: "Panel's board", meshes: [createBoxMesh()] }
    const original = PcbAssemblyStepWriter.write(assembly)
    const custom = PcbAssemblyStepWriter.write({
        ...assembly,
        producer: "Board's\nEditor"
    })
    const [header, data] = custom.split('\nDATA;')
    assert.match(
        header,
        /FILE_DESCRIPTION\(\('Board''s Editor assembly export'/
    )
    assert.match(
        header,
        /FILE_NAME\('Panel''s board.step','',\('Board''s Editor'\)/
    )
    assert.equal(header.split("Board''s Editor").length, 6)
    assert.equal(data, original.split('\nDATA;')[1])
})
