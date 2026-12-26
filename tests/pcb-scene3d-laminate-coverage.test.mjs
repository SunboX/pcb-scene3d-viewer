import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dGeometryTransfer } from '../src/PcbScene3dGeometryTransfer.mjs'
import { PcbScene3dRuntimeBoardMeshes } from '../src/PcbScene3dRuntimeBoardMeshes.mjs'

/** Place a mask-only window across the right edge of a synthetic board. */
function opening(bottom, y) {
    return {
        x: 110,
        y: y - 5,
        isSolderMaskOnly: true,
        ...(bottom
            ? { sizeBottomX: 24, sizeBottomY: 20, shapeBottom: 2 }
            : { sizeTopX: 24, sizeTopY: 20, shapeTop: 2 })
    }
}

/** Render the actual board geometry including the shifted mask layers. */
function board(pads, vias = [], assembly = false) {
    return PcbScene3dRuntimeBoardMeshes.buildBoardMesh(
        THREE,
        {
            board: { widthMil: 200, heightMil: 140, thicknessMil: 30 },
            boardAssemblyModel: assembly ? {} : null,
            detail: { pads, vias }
        },
        (x, y) => ({ x: x - 10, y: y + 5 })
    )
}

/** All three corners must carry the same pair on a given wall fragment. */
function coverage(mesh, y, z) {
    const [hit] = new THREE.Raycaster(
        new THREE.Vector3(110, y, z),
        new THREE.Vector3(-1, 0, 0)
    ).intersectObject(mesh, false)
    assert.equal(hit.point.x, 100)
    assert.equal(hit.face.materialIndex, 1)
    const { a, b, c } = hit.face
    const mask = mesh.geometry.attributes.laminateCoverage
    const values = [a, b, c].map((i) => [mask.getX(i), mask.getY(i)])
    assert.deepEqual(values[0], values[1])
    assert.deepEqual(values[1], values[2])
    return values[0]
}

/** Collect the unchanged copper barrel vertices across all material runs. */
function plated(geometry) {
    return geometry.groups
        .filter((g) => g.materialIndex === 2)
        .flatMap(({ start, count }) => [
            ...geometry.attributes.position.array.slice(
                3 * start,
                3 * (start + count)
            )
        ])
}

test('one small window interrupts only the matching side of a long wall', () => {
    const mesh = board([opening(false, 0)])
    for (const z of [-14, 14]) {
        for (const y of [-10.01, 10.01])
            assert.deepEqual(coverage(mesh, y, z), [1, 1])
        for (const y of [-9.99, 9.99])
            assert.deepEqual(coverage(mesh, y, z), [0, 1])
    }
    const { laminateCoverage, position, normal, uv } = mesh.geometry.attributes
    assert.equal(laminateCoverage.itemSize, 2)
    assert.equal(laminateCoverage.normalized, true)
    for (const attribute of [laminateCoverage, normal, uv]) {
        assert.equal(attribute.count, position.count)
    }
    assert.equal(
        position.count,
        board([]).geometry.attributes.position.count + 12
    )
})

test('overlapping openings on either side survive a geometry worker transfer', () => {
    const mesh = board([
        opening(false, 0),
        opening(false, 2),
        opening(true, 10)
    ])
    const { payload, transferables } =
        PcbScene3dGeometryTransfer.serialize(mesh)
    const result = PcbScene3dGeometryTransfer.deserialize(
        THREE,
        structuredClone(payload, { transfer: transferables })
    )
    const locations = [-15, -5, 5, 11, 15, 25]
    assert.deepEqual(
        locations.map((y) => coverage(result, y, 7)),
        [
            [1, 1],
            [0, 1],
            [0, 0],
            [0, 0],
            [1, 0],
            [1, 1]
        ]
    )
})

test('plated walls remain copper when an opening covers the drill and the board edge', () => {
    const vias = [{ x: 102, y: -5, diameter: 10, holeDiameter: 6 }]
    const reference = board([], vias)
    const mesh = board([opening(true, 0)], vias)
    assert.ok(plated(reference.geometry).length > 0)
    assert.deepEqual(plated(mesh.geometry), plated(reference.geometry))
    assert.deepEqual(coverage(mesh, 1, 7), [1, 0])
    const [barrel] = new THREE.Raycaster(
        new THREE.Vector3(92, 0, 1),
        new THREE.Vector3(1, 0, 0)
    ).intersectObject(mesh, false)
    assert.equal(barrel.face.materialIndex, 2)
})

test('assembly films use the same local top and bottom coverage at the core edge', () => {
    const mesh = board([opening(false, 0), opening(true, 10)], [], true)
    assert.deepEqual(coverage(mesh, -5, 6), [0, 1])
    assert.deepEqual(coverage(mesh, 5, 6), [0, 0])
    assert.deepEqual(coverage(mesh, 15, 6), [1, 0])
    assert.deepEqual(coverage(mesh, 25, 6), [1, 1])
})

test('no wall attribute is allocated for intact edges of generated or assembly boards', () => {
    for (const mesh of [
        board([]),
        board([{ ...opening(false, 0), x: 10 }]),
        board([], [], true),
        board([{ ...opening(false, 0), x: 10 }], [], true)
    ]) {
        assert.equal(mesh.geometry.attributes.laminateCoverage, undefined)
    }
})
