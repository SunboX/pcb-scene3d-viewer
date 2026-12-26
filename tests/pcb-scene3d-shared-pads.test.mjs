import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dCopperDetailGroupBuilder } from '../src/PcbScene3dCopperDetailGroupBuilder.mjs'
import { PcbScene3dPadFactory } from '../src/PcbScene3dPadFactory.mjs'
import { PcbScene3dPadOcclusions } from '../src/PcbScene3dPadOcclusions.mjs'
import { PcbScene3dPadOutline } from '../src/PcbScene3dPadOutline.mjs'
import { PcbScene3dPadOutlineResolver } from '../src/PcbScene3dPadOutlineResolver.mjs'
import { PcbScene3dSilkscreenChunkedFactory } from '../src/PcbScene3dSilkscreenChunkedFactory.mjs'
import { PcbScene3dSilkscreenCopperCutoutBuilder } from '../src/PcbScene3dSilkscreenCopperCutoutBuilder.mjs'
import { PcbScene3dSilkscreenReach } from '../src/PcbScene3dSilkscreenReach.mjs'
import { PcbScene3dStaticMeshes } from '../src/PcbScene3dStaticMeshes.mjs'
import { PcbScene3dViaFactory } from '../src/PcbScene3dViaFactory.mjs'
import { MeshFixtures } from './helpers/MeshFixtures.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const { coverCount, random } = PolygonFixtures
const { meshes } = MeshFixtures

/** An angle in millimeters whose middle is not the middle of its box. */
const ANGLE = [
    [0, 0],
    [4, 0],
    [4, 1],
    [1, 1],
    [1, 4],
    [0, 4]
]

/**
 * Keeps a board point where it is.
 * @param {number} x X coordinate.
 * @param {number} y Y coordinate.
 * @returns {{ x: number, y: number }}
 */
function samePoint(x, y) {
    return { x, y }
}

/**
 * Turns an outline and moves it to a place on the board.
 * @param {number[][]} outline Points.
 * @param {number} x X coordinate of the place.
 * @param {number} y Y coordinate of the place.
 * @param {number} angleDeg Turn.
 * @param {number} [noise] Largest error of every coordinate.
 * @returns {{ x: number, y: number }[]}
 */
function placed(outline, x, y, angleDeg, noise = 0) {
    const next = random(3)
    return outline.map((point) => {
        const [turnedX, turnedY] = PcbScene3dPadOutline.rotate(point, angleDeg)
        return {
            x: x + turnedX + (next() - 0.5) * 2 * noise,
            y: y + turnedY + (next() - 0.5) * 2 * noise
        }
    })
}

/**
 * Lists the triangles below a node as they lie in the scene.
 * @param {any} root Node.
 * @returns {number[]} Coordinates, nine per triangle.
 */
function positionsOf(root) {
    root.updateMatrixWorld(true)
    return meshes(root).flatMap((mesh) => {
        const geometry = mesh.geometry.index
            ? mesh.geometry.toNonIndexed()
            : mesh.geometry
        const places = mesh.isInstancedMesh
            ? Array.from({ length: mesh.count }, (_, index) => {
                  const place = new THREE.Matrix4()
                  mesh.getMatrixAt(index, place)
                  return place.premultiply(mesh.matrixWorld)
              })
            : [mesh.matrixWorld]
        return places.flatMap((place) => [
            ...geometry.clone().applyMatrix4(place).getAttribute('position')
                .array
        ])
    })
}

/**
 * Builds the pads of the upper face.
 * @param {object[]} pads Pads.
 * @returns {any}
 */
function buildPads(pads) {
    return PcbScene3dPadFactory.buildGroup(THREE, pads, 0, samePoint)
}

/**
 * Counts the triangles of the only pad.
 * @param {object} pad Pad.
 * @returns {number}
 */
function triangleCount(pad) {
    return positionsOf(buildPads([{ x: 0, y: 0, ...pad }])).length / 9
}

test('equal outlines of pads refer to the same regions', () => {
    const resolver = new PcbScene3dPadOutlineResolver()
    const places = [
        [0, 0, 0],
        [70, -30, 0],
        [12.3456789, 98.7654321, 90],
        [-5, 8, 33]
    ]
    const resolved = places.map(([x, y, angle]) =>
        // Files round their coordinates to a nanometer or so.
        resolver.resolve(placed(ANGLE, x, y, angle, 0.000001), angle)
    )
    const regions = resolved.map(({ fields }) => fields.outlineRegions)
    assert.equal(regions[0].flat(2).length, 6)
    assert.equal(new Set(regions).size, 1)

    // Every pad still states its own place.
    const [{ center: start }] = resolved
    resolved.forEach(({ center }, index) => {
        const [x, y, angle] = places[index]
        const [turnedX, turnedY] = PcbScene3dPadOutline.rotate(
            [start.x, start.y],
            angle
        )
        assert.ok(Math.abs(center.x - (x / 0.0254 + turnedX)) < 0.001)
        assert.ok(Math.abs(center.y - (y / 0.0254 + turnedY)) < 0.001)
    })
})

test('outlines that differ a little more keep regions of their own', () => {
    const resolver = new PcbScene3dPadOutlineResolver()
    const wider = ANGLE.map(([x, y]) => [x === 4 ? 4.0002 : x, y])
    const [first, second, mirrored] = [
        ANGLE,
        wider,
        ANGLE.map(([x, y]) => [-x, y]).reverse()
    ].map(
        (outline) =>
            resolver.resolve(placed(outline, 0, 0, 0), 0).fields.outlineRegions
    )
    assert.equal(new Set([first, second, mirrored]).size, 3)
    // Plain rectangles need no outline at all.
    const rectangle = [
        [0, 0],
        [3, 0],
        [3, 1],
        [0, 1]
    ]
    assert.deepEqual(resolver.resolve(placed(rectangle, 0, 0, 0), 0).fields, {})
    assert.equal(resolver.resolve([{ x: 1, y: 1 }], 0), null)
})

test('pads with the same outline share one geometry', () => {
    const resolver = new PcbScene3dPadOutlineResolver()
    const pads = Array.from({ length: 5 }, (_, index) => {
        const { center, size, fields } = resolver.resolve(
            placed(ANGLE, index * 10, 0, 0),
            0
        )
        return {
            ...center,
            ...structuredClone(fields),
            sizeTopX: size.width,
            sizeTopY: size.height
        }
    })
    const geometries = meshes(buildPads(pads)).map(({ geometry }) => geometry)
    assert.equal(geometries.length, 5)
    assert.equal(new Set(geometries).size, 1)
})

test('small round shapes are drawn with fewer triangles than large ones', () => {
    const soft = (radius) =>
        triangleCount({
            sizeTopX: 90,
            sizeTopY: 60,
            hasRoundedRect: true,
            cornerRadiusTop: radius
        })
    assert.ok(soft(2) < soft(10))
    assert.ok(soft(10) < soft(25))

    const drilled = (hole, shapeTop) =>
        triangleCount({
            sizeTopX: hole * 2,
            sizeTopY: hole * 2,
            holeDiameter: hole,
            shapeTop
        })
    for (const shape of [1, 2]) {
        assert.ok(drilled(6, shape) < drilled(20, shape))
        // More pieces would not be visible, not even on the largest pads.
        assert.equal(drilled(4000, shape), drilled(8000, shape))
    }

    const via = (diameter) =>
        positionsOf(
            PcbScene3dViaFactory.buildGroup(
                THREE,
                [{ x: 0, y: 0, diameter, holeDiameter: diameter / 2 }],
                60,
                samePoint
            )
        ).length
    assert.ok(via(10) < via(90))
})

test('covered copper ends at the rotated, offset pad edges', () => {
    // The copper of this pad lies above its hole, because the pad is turned.
    const pad = {
        x: 0,
        y: 0,
        rotation: 90,
        holeDiameter: 20,
        sizeTopX: 60,
        sizeTopY: 40,
        shapeTop: 2,
        offsetTopX: 100,
        offsetTopY: 0,
        hasTopSolderMaskOpening: true
    }
    const [low, high] = [0, 100].map((y) => ({
        x1: -90,
        y1: y,
        x2: 190,
        y2: y,
        width: 12,
        layerId: 1
    }))
    const group = PcbScene3dCopperDetailGroupBuilder.build(
        THREE,
        {
            sourceFormat: 'altium',
            board: { widthMil: 1000, heightMil: 1000, thicknessMil: 60 },
            detail: { pads: [pad], tracks: [low, high] }
        },
        30,
        samePoint
    )
    const covered = group.getObjectByName('mask-covered-copper-tracks')
    const positions = positionsOf(covered)
    const isCovered = (x, y) => coverCount(positions, x, y) > 0

    assert.deepEqual(
        [-60, 40, 80, 100, 120, 160].map((x) => isCovered(x, 1)),
        [true, true, true, true, true, true]
    )
    assert.deepEqual(
        [-60, -20.01, -19.99, 0, 19.99, 20.01, 60].map((x) =>
            isCovered(x, 101)
        ),
        [true, true, false, false, false, true, true]
    )
})

test('narrow, rounded and drilled openings follow each vertex of the metal edge', () => {
    for (const shape of [
        { sizeTopX: 6, sizeTopY: 28, shapeTop: 2 },
        { sizeTopX: 12, sizeTopY: 12, shapeTop: 1 },
        { sizeTopX: 42, sizeTopY: 21, shapeTop: 1 },
        { sizeTopX: 53, sizeTopY: 53, shapeTop: 1, holeDiameter: 24 }
    ]) {
        const pad = { x: 30, y: -16, rotation: 19, ...shape }
        const [opening] = PcbScene3dPadOcclusions.resolve([pad], 'top')
        const positions = positionsOf(buildPads([pad]))
        const edge = []
        for (let i = 0; i < positions.length; i += 3) {
            const x = positions[i],
                y = positions[i + 1]
            const dist = Math.hypot(x - pad.x, y - pad.y)
            if (dist > (pad.holeDiameter || 0) / 2 + 0.001) edge.push({ x, y })
        }
        for (const [source, other] of [
            [opening, edge],
            [edge, opening]
        ]) {
            for (const { x, y } of source) {
                assert.ok(
                    other.some((p) => Math.hypot(x - p.x, y - p.y) < 1e-4)
                )
            }
        }
    }
})

test('raised copper clears only open via annuli on the faces the drill reaches', () => {
    const vias = [
        { isTentingTop: false, isTentingBottom: true },
        { isTentingTop: true, isTentingBottom: false },
        { layers: ['inner1', 'bottom'] },
        { layers: ['top', 'inner2'] },
        { layers: ['inner1', 'inner2'] }
    ].map((fields, i) => ({
        x: i * 50,
        y: 25,
        diameter: 30,
        holeDiameter: 10,
        isTentingTop: false,
        isTentingBottom: false,
        ...fields
    }))
    const openings = PcbScene3dPadOcclusions.openings({ vias })
    for (const [side, centers] of [
        ['top', [0, 150]],
        ['bottom', [50, 100]]
    ]) {
        const rings = openings[side]
        assert.equal(rings.length, centers.length)
        rings.forEach((ring, i) => {
            for (const point of ring)
                assert.ok(
                    Math.abs(
                        Math.hypot(point.x - centers[i], point.y - 25) - 15
                    ) < 1e-6
                )
        })
    }
})

test('mask-only apertures and inner layers cannot add a covered copper pad', () => {
    const pad = {
        x: 20,
        y: 10,
        sizeTopX: 4,
        sizeTopY: 12,
        shapeTop: 2,
        sizeBottomX: 14,
        sizeBottomY: 20,
        shapeBottom: 2,
        hasTopSolderMaskOpening: false,
        hasBottomSolderMaskOpening: true
    }
    const pads = [
        pad,
        { ...pad, x: 50, isSolderMaskOnly: true },
        { ...pad, x: 80, layerId: 2 }
    ]
    assert.deepEqual(PcbScene3dPadOcclusions.resolve(pads, 'bottom', true), [])
    const closed = PcbScene3dPadOcclusions.resolve(pads, 'top', true)
    assert.equal(closed.length, 1)
    assert.deepEqual(
        closed[0].map((p) => p.x),
        [18, 22, 22, 18]
    )
    assert.deepEqual(PcbScene3dPadOcclusions.resolve(pads, 'top'), [])
})

test('silkscreen is found wherever one of its strokes or areas lies', () => {
    const near = (silkscreen, x, y, radius = 1) =>
        new PcbScene3dSilkscreenReach(silkscreen).touchesCircle(x, y, radius)

    const tracks = [{ x1: 0, y1: 0, x2: 100, y2: 0, width: 10 }]
    assert.equal(near({ tracks }, 50, 5), true)
    assert.equal(near({ tracks }, 50, 60), false)
    assert.equal(near({ tracks }, 50, 60, 55), true)

    const arcs = [
        { x: 0, y: 0, radius: 40, startAngle: 0, endAngle: 90, width: 4 }
    ]
    assert.equal(near({ arcs }, 0, 41), true)
    assert.equal(near({ arcs }, 0, 60), false)

    const fills = [
        { x1: 200, y1: 0, x2: 240, y2: 30 },
        {
            points: [
                { x: 0, y: 200 },
                { x: 50, y: 200 },
                { x: 0, y: 260 }
            ]
        },
        // This area bulges out of its corners.
        {
            points: [
                { x: 0, y: -300 },
                {
                    x: 100,
                    y: -300,
                    isArc: true,
                    centerX: 50,
                    centerY: -300,
                    radius: 50
                }
            ]
        }
    ]
    assert.equal(near({ fills }, 239, 29), true)
    assert.equal(near({ fills }, 10, 250), true)
    assert.equal(near({ fills }, 50, -345), true)
    assert.equal(near({ fills }, 120, 100), false)

    const texts = [{ text: 'HI', x: 0, y: 0, height: 50, strokeWidth: 6 }]
    assert.equal(near({ texts }, 10, 20, 30), true)
    assert.equal(near({ texts }, 900, 900), false)
    assert.equal(near(undefined, 0, 0, 1000), false)
})

test('only pads and drills near the silkscreen are cut out of it', async () => {
    const detail = {
        pads: Array.from({ length: 200 }, (_, index) => ({
            x: (index % 20) * 50,
            y: Math.floor(index / 20) * 50,
            sizeTopX: 30,
            sizeTopY: 20,
            sizeBottomX: 30,
            sizeBottomY: 20,
            holeDiameter: index % 3 ? 0 : 8,
            hasTopSolderMaskOpening: true,
            hasBottomSolderMaskOpening: true
        })),
        vias: [{ x: 500, y: 110, diameter: 20, holeDiameter: 10 }]
    }
    const silkscreen = {
        top: {
            tracks: [
                { x1: -20, y1: 105, x2: 980, y2: 105, width: 6 },
                { x1: 420, y1: -20, x2: 420, y2: 470, width: 6 }
            ]
        },
        bottom: {}
    }
    const applied = PcbScene3dSilkscreenCopperCutoutBuilder.apply(
        silkscreen,
        detail
    )
    const everything = PcbScene3dSilkscreenCopperCutoutBuilder.build(detail)
    assert.equal(everything.top.length, 201)
    assert.ok(applied.top.copperCutouts.length >= 28)
    assert.ok(applied.top.copperCutouts.length < 40)
    assert.ok(applied.top.drillCutouts.length < 15)
    assert.equal(applied.bottom.copperCutouts.length, 0)

    // The picture is the same as with all of them.
    const [few, all] = await Promise.all(
        [
            applied.top,
            {
                ...applied.top,
                copperCutouts: everything.top,
                drillCutouts: applied.top.drillCutouts
            }
        ].map((top) =>
            PcbScene3dSilkscreenChunkedFactory.buildGroup(
                THREE,
                { top },
                10,
                -10,
                samePoint
            )
        )
    )
    const next = random(4)
    const points = Array.from({ length: 3000 }, (_, index) =>
        index % 2
            ? { x: next() * 1000 - 20, y: 102 + next() * 6 }
            : { x: 417 + next() * 6, y: next() * 480 - 20 }
    )
    const seen = MeshFixtures.seenFromAbove(few, points)
    assert.deepEqual(seen, MeshFixtures.seenFromAbove(all, points))
    assert.ok(seen.filter(Boolean).length > 1000)
    assert.ok(seen.filter((color) => !color).length > 500)
})

test('replaced meshes go in one pass and take their empty groups along', () => {
    const root = new THREE.Group()
    const groups = Array.from({ length: 4 }, () => new THREE.Group())
    const parts = Array.from({ length: 6 }, () => new THREE.Mesh())
    groups[0].add(parts[0], parts[1])
    groups[1].add(groups[2])
    groups[2].add(parts[2])
    root.add(parts[3], groups[0], parts[4], groups[1], groups[3], parts[5])

    PcbScene3dStaticMeshes.removeEmptyGroups(
        root,
        new Set([parts[1], parts[2], parts[4]])
    )
    assert.deepEqual(root.children, [parts[3], groups[0], parts[5]])
    assert.deepEqual(groups[0].children, [parts[0]])
    for (const node of [parts[1], parts[2], parts[4], groups[1], groups[3]]) {
        assert.equal(node.parent, null)
    }
    assert.equal(groups[0].parent, root)
})
