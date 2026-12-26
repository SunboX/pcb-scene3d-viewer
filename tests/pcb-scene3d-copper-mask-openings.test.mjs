import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dCopperDetailGroupBuilder } from '../src/PcbScene3dCopperDetailGroupBuilder.mjs'
import { PcbScene3dPadOcclusions } from '../src/PcbScene3dPadOcclusions.mjs'
import { PcbScene3dSurfaceStack } from '../src/PcbScene3dSurfaceStack.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const { coverCount, rectangle, triangleArea } = PolygonFixtures
const EXPOSED = 'exposed-copper-in-mask-openings'
const TRACKS = 'mask-covered-copper-tracks'
const FILLS = 'mask-covered-copper-fills'
const TOP = 30

/** Build a small centered board from normalized primitives. */
function build(detail, board = {}) {
    const root = PcbScene3dCopperDetailGroupBuilder.build(
        THREE,
        {
            sourceFormat: 'altium',
            board: {
                thicknessMil: TOP * 2,
                widthMil: 300,
                heightMil: 250,
                surfaceColor: 0xaa0000,
                ...board
            },
            detail
        },
        TOP + PcbScene3dSurfaceStack.copperCenter,
        (x, y) => ({ x: x - 40, y: y - 10 })
    )
    root.updateMatrixWorld(true)
    return root
}

/** Read the real vertex coordinates, including the underside transform. */
function coordinates(group, name) {
    const mesh = group.getObjectByName(name)
    assert.ok(mesh, name)
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld)
    const { position, normal } = geometry.attributes
    assert.equal(position.count, normal.count)
    return position.array
}

/** Assert all the horizontal triangles lie on the requested board face. */
function checkSurface(positions, z) {
    let count = 0
    for (let i = 2; i < positions.length; i += 9) {
        if (
            positions[i] !== positions[i + 3] ||
            positions[i] !== positions[i + 6]
        )
            continue
        assert.ok(Math.abs(positions[i] - z) < 0.0001)
        count++
    }
    assert.ok(count > 0)
}

/** Measure only the walls from the bare copper to the top of the mask. */
function rimLength(positions, high) {
    const low = PcbScene3dSurfaceStack.copper
    const triangle = new THREE.Triangle()
    let area = 0
    for (let i = 0; i < positions.length; i += 9) {
        triangle.a.fromArray(positions, i)
        triangle.b.fromArray(positions, i + 3)
        triangle.c.fromArray(positions, i + 6)
        const heights = [triangle.a, triangle.b, triangle.c].map(
            (p) => Math.abs(p.z) - TOP
        )
        if (Math.abs(Math.min(...heights) - low) > 0.0001) continue
        assert.ok(Math.abs(Math.max(...heights) - high) < 0.0001)
        area += triangle.getArea()
    }
    return area / (high - low)
}

test('a routed trace is bare only between its rotated pad and the film edge', () => {
    const group = build({
        pads: [
            {
                x: 40,
                y: 30,
                layerId: 1,
                sizeTopX: 30,
                sizeTopY: 20,
                shapeTop: 2,
                rotation: 90,
                effectiveSolderMaskExpansion: 4
            }
        ],
        tracks: [{ layerId: 1, x1: 40, y1: 30, x2: 90, y2: 30, width: 8 }]
    })
    const bare = coordinates(group, EXPOSED)
    const covered = coordinates(group, TRACKS)
    const xs = [9.99, 10.01, 13.99, 14.01, 25.5]
    assert.deepEqual(
        xs.map((x) => coverCount(bare, x, 21)),
        [0, 1, 1, 0, 0]
    )
    assert.deepEqual(
        xs.map((x) => coverCount(covered, x, 21)),
        [0, 0, 0, 1, 1]
    )
    assert.ok(Math.abs(triangleArea(bare) - 4 * 8) < 0.001)
    checkSurface(bare, TOP + PcbScene3dSurfaceStack.copper)
    checkSurface(covered, TOP + PcbScene3dSurfaceStack.track)
    assert.ok(
        Math.abs(rimLength(covered, PcbScene3dSurfaceStack.track) - 8) < 0.001
    )
    const metal = group.getObjectByName(EXPOSED).material
    assert.equal(metal.color.getHex(), 0xd9a61d)
    assert.equal(metal.polygonOffsetFactor, 0)
    assert.ok(
        metal.metalness > group.getObjectByName(TRACKS).material.metalness
    )
})

test('overlapping mask-only apertures expose a pour once and leave board slots empty', () => {
    const pads = [40, 50].map((x) => ({
        x,
        y: 30,
        layerId: 1,
        isSolderMaskOnly: true,
        sizeTopX: 20,
        sizeTopY: 20,
        shapeTop: 2
    }))
    const group = build(
        {
            pads,
            fills: [{ layerId: 1, points: rectangle(0, 0, 80, 60) }]
        },
        { cutouts: [{ points: rectangle(40, 26, 44, 34) }] }
    )
    const bare = coordinates(group, EXPOSED)
    const covered = coordinates(group, FILLS)
    const slot = 4 * 8
    const area = 30 * 20
    assert.ok(Math.abs(triangleArea(bare) - (area - slot)) < 0.001)
    assert.ok(Math.abs(triangleArea(covered) - (80 * 60 - area)) < 0.001)
    assert.equal(coverCount(bare, 2, 21), 0)
    assert.equal(coverCount(covered, 2, 21), 0)
    checkSurface(bare, TOP + PcbScene3dSurfaceStack.copper)
    checkSurface(covered, TOP + PcbScene3dSurfaceStack.covered)
    const perimeter = 2 * (30 + 20)
    assert.ok(
        Math.abs(
            rimLength(covered, PcbScene3dSurfaceStack.covered) - perimeter
        ) < 0.001
    )
})

test('a circular pad, exposed rim and covered pour meet without losing any copper', () => {
    const pads = [
        {
            x: 40,
            y: 30,
            sizeTopX: 20,
            sizeTopY: 20,
            shapeTop: 1,
            rotation: 17,
            effectiveSolderMaskExpansion: 4
        }
    ]
    const group = build({
        pads,
        fills: [{ layerId: 1, points: rectangle(0, 0, 80, 60) }]
    })
    const bare = triangleArea(coordinates(group, EXPOSED))
    const covered = triangleArea(coordinates(group, FILLS))
    const [outline] = PcbScene3dPadOcclusions.resolve(pads, 'top')
    const pad = Math.abs(PolygonFixtures.area(outline))
    assert.ok(Math.abs(covered + bare + pad - 80 * 60) < 0.001)
})

test('arc and stroke lettering keep the same copper surface in an open mask', () => {
    const pads = [
        {
            x: 40,
            y: 30,
            sizeTopX: 100,
            sizeTopY: 100,
            shapeTop: 2,
            isSolderMaskOnly: true
        }
    ]
    const arc = {
        x: 40,
        y: 30,
        radius: 16,
        startAngle: 0,
        endAngle: 180,
        width: 4,
        layerId: 1
    }
    const text = {
        x: 40,
        y: 30,
        value: 'R',
        layer: 'F.Cu',
        sizeX: 12,
        sizeY: 12,
        thickness: 2
    }
    for (const detail of [{ arcs: [arc] }, { copperTexts: [text] }]) {
        const group = build({ pads, ...detail })
        const bare = coordinates(group, EXPOSED)
        assert.ok(triangleArea(bare) > 0)
        checkSurface(bare, TOP + PcbScene3dSurfaceStack.copper)
        assert.equal(
            group.getObjectByName('mask-covered-copper-arcs'),
            undefined
        )
        assert.equal(
            group.getObjectByName('mask-covered-copper-text'),
            undefined
        )
    }
})

test('a fully open bottom trace stays on the underside without a masked remainder', () => {
    const group = build({
        pads: [
            {
                x: 40,
                y: 30,
                layerId: 32,
                isSolderMaskOnly: true,
                sizeBottomX: 40,
                sizeBottomY: 30,
                shapeBottom: 2
            }
        ],
        tracks: [{ layerId: 32, x1: 30, y1: 30, x2: 50, y2: 30, width: 6 }]
    })
    const bare = coordinates(group, EXPOSED)
    assert.equal(group.getObjectByName(TRACKS), undefined)
    assert.equal(coverCount(bare, 2, 21), 1)
    assert.equal(coverCount(bare, 2, -21), 0)
    checkSurface(bare, -TOP - PcbScene3dSurfaceStack.copper)
})

test('only the open side of a via exposes additional copper outside its annulus', () => {
    const group = build({
        vias: [
            {
                x: 40,
                y: 30,
                diameter: 20,
                holeDiameter: 8,
                isTentingTop: true,
                isTentingBottom: false,
                solderMaskExpansionBack: 5,
                solderMaskExpansionLinked: false
            }
        ],
        tracks: [1, 32].map((layerId) => ({
            layerId,
            x1: 40,
            y1: 30,
            x2: 90,
            y2: 30,
            width: 6
        }))
    })
    const bare = coordinates(group, EXPOSED)
    checkSurface(bare, -TOP - PcbScene3dSurfaceStack.copper)
    assert.deepEqual(
        [2, 8, 12, 16].map((x) => coverCount(bare, x, 21)),
        [0, 0, 1, 0]
    )
    const tracks = group.getObjectsByProperty('name', TRACKS)
    assert.equal(tracks.length, 2)
    const sides = tracks.map((track) => coordinates(track, TRACKS))
    assert.deepEqual(
        sides.map((side) => coverCount(side, 12, 21)),
        [1, 0]
    )
    assert.deepEqual(
        sides.map((side) => coverCount(side, 16, 21)),
        [1, 1]
    )
})

test('masked annuli close the bore and meet each track exactly at its outside wall on either face', () => {
    const group = build({
        vias: [
            {
                x: 40,
                y: 30,
                diameter: 30,
                holeDiameter: 12,
                isTentingTop: true,
                isTentingBottom: true
            }
        ],
        tracks: [1, 32].map((layerId) => ({
            layerId,
            x1: 40,
            y1: 30,
            x2: 90,
            y2: 30,
            width: 6
        }))
    })
    const rings = group.getObjectsByProperty('name', 'mask-covered-via')
    const tracks = group.getObjectsByProperty('name', TRACKS)
    assert.equal(rings.length, 2)
    assert.equal(tracks.length, 2)
    const z = TOP + PcbScene3dSurfaceStack.track
    for (const sign of [-1, 1]) {
        const surface = (x) =>
            new THREE.Raycaster(
                new THREE.Vector3(x, 20, sign * 60),
                new THREE.Vector3(0, 0, -sign)
            ).intersectObject(group, true)[0]
        const inner = surface(7.2)
        const outside = surface(15.05)
        assert.equal(surface(0), undefined)
        assert.equal(inner.object.name, 'mask-covered-via')
        assert.ok(inner.point.z * sign > z + 0.1)
        assert.equal(outside.object.name, TRACKS)
        assert.ok(
            inner.object.material.color.equals(outside.object.material.color)
        )
        for (const key of ['metalness', 'roughness', 'polygonOffset']) {
            assert.equal(
                inner.object.material[key],
                outside.object.material[key]
            )
        }
        for (const x of [14.98, 14.999, 15.001, 15.02]) {
            assert.ok(Math.abs(surface(x).point.z * sign - z) < 0.002)
        }
        // An observer looking out from the drill sees a continuous inner
        // wall below the lip, even directly along the connected track.
        const wall = new THREE.Raycaster(
            new THREE.Vector3(0, 20, sign * (z - 0.5)),
            new THREE.Vector3(1, 0, 0)
        ).intersectObject(group, true)[0]
        assert.equal(wall.object, inner.object)
        assert.ok(Math.abs(wall.distance - 6) < 0.001)
    }
})
