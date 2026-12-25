import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import test from 'node:test'
import * as THREE from 'three'
import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbAssemblyStepWriter } from '../src/PcbAssemblyStepWriter.mjs'
import { PcbScene3dBoardPieces } from '../src/PcbScene3dBoardPieces.mjs'
import { PcbScene3dBoardShapeFactory } from '../src/PcbScene3dBoardShapeFactory.mjs'
import { PcbScene3dCopperDetailGroupBuilder } from '../src/PcbScene3dCopperDetailGroupBuilder.mjs'
import { PcbScene3dCopperDrillCutoutBuilder } from '../src/PcbScene3dCopperDrillCutoutBuilder.mjs'
import { PcbScene3dDrillVoidFactory } from '../src/PcbScene3dDrillVoidFactory.mjs'
import { PcbScene3dPadFactory } from '../src/PcbScene3dPadFactory.mjs'
import { PcbScene3dRuntimeBoardMeshes } from '../src/PcbScene3dRuntimeBoardMeshes.mjs'
import { PcbScene3dShapeHoleMerger } from '../src/PcbScene3dShapeHoleMerger.mjs'
import { MilledBoardFixtures } from './helpers/MilledBoardFixtures.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const { arc, compare, distance, hole, scene, slot, toMiddle, upperFaces, way } =
    MilledBoardFixtures
const { circle, coverCount, isInside, random, rectangle } = PolygonFixtures
const EXACT = { filled: 0, open: 0, doubled: 0 }

/**
 * Checks that the board is open in its holes and nowhere else, in the view, in
 * its solder mask, and in an export.
 * @param {object[]} holes Holes.
 * @param {object} [fields] Further fields of the board.
 * @returns {void}
 */
function assertExact(holes, fields) {
    const faces = upperFaces(scene(holes, fields))
    for (const [name, positions] of Object.entries(faces)) {
        assert.deepEqual(compare(positions, holes), EXACT, name)
    }
}

/**
 * Builds the meshes of an exported board.
 * @param {object[]} holes Holes.
 * @returns {Promise<object[]>}
 */
async function exportBoard(holes) {
    const { meshes } = await PcbAssemblyGeometryBuilder.build(scene(holes))
    return meshes.filter(({ name }) => /^board/u.test(name))
}

test('milled curves stay open along their whole way', () => {
    assertExact(way(arc(1000, 700, 300, 0, 180), 60))
    assertExact(way(arc(1000, 700, 130, 250, 20), 90))
})

test('holes that cross, touch in a row, or lie in each other stay open', () => {
    assertExact([
        slot([600, 750], [1400, 750], 80),
        slot([1000, 400], [1000, 1100], 80),
        slot([1100, 300], [1500, 900], 50)
    ])
    assertExact(
        Array.from({ length: 14 }, (_, index) =>
            hole(500 + index * 30, 700 + index * 9, 50)
        )
    )
    assertExact([
        hole(600, 700, 60),
        slot([600, 700], [1000, 700], 60),
        hole(1000, 700, 140),
        hole(1010, 700, 20)
    ])
    assertExact([hole(700, 700, 90)], {
        cutouts: [{ points: rectangle(690, 660, 720, 740) }]
    })
})

test('ways can cross the edge and cut a board into pieces', () => {
    assertExact([slot([1800, 500], [2100, 500], 60)])
    assertExact(way(arc(2000, 750, 250, 0, 360), 60))
    assertExact([
        ...way(
            [
                [1000, -100],
                [1000, 600],
                [1200, 800],
                [1200, 1600]
            ],
            60
        ),
        // Holes stay in the piece that they lie in.
        hole(500, 500, 80),
        hole(1500, 500, 80),
        slot([1500, 1000], [1700, 1200], 50)
    ])
})

test('a way around an island leaves it in its place', () => {
    assertExact([
        ...way(arc(1000, 700, 300, 0, 360), 60),
        hole(1000, 700, 100),
        hole(300, 300, 100)
    ])
})

test('a way around the whole board keeps the board', () => {
    const [r, w, h] = [100, 2000, 1500]
    const around = (reach) => [
        ...arc(w + reach - r, h + reach - r, r, 0, 90),
        ...arc(r - reach, h + reach - r, r, 90, 180),
        ...arc(r - reach, r - reach, r, 180, 270),
        ...arc(w + reach - r, r - reach, r, 270, 360),
        [w + reach, h + reach - r]
    ]
    assertExact([...way(around(30), 60), hole(400, 400, 60)])
    assertExact([...way(around(0), 60), hole(400, 400, 60)])
})

test('random rows of holes stay open', () => {
    const next = random(11)
    for (let round = 0; round < 12; round += 1) {
        const holes = []
        let [x, y] = [400 + 1200 * next(), 300 + 900 * next()]
        const diameter = 30 + 70 * next()
        while (holes.length < 60) {
            const angle = 360 * next()
            const [from, turn] = [(angle * Math.PI) / 180, 360 * next() - 180]
            const radius = 60 + 300 * next()
            const points =
                next() < 0.4
                    ? [
                          [x, y],
                          [x + 600 * next() - 300, y + 600 * next() - 300]
                      ]
                    : arc(
                          x - radius * Math.cos(from),
                          y - radius * Math.sin(from),
                          radius,
                          angle,
                          angle + turn
                      )
            holes.push(...way(points, diameter))
            ;[x, y] = points.at(-1)
        }
        assertExact(holes)
    }
})

test('holes that keep apart stay what they are', () => {
    const outline = rectangle(0, 0, 1000, 600)
    const holes = [
        { isCircular: true, centerX: 300, centerY: 300, radius: 20 },
        { points: rectangle(400, 200, 500, 300) },
        { isCircular: true, centerX: 341, centerY: 300, radius: 20 },
        // Its corner touches the rectangle.
        { points: rectangle(500, 300, 600, 400) },
        // Holes elsewhere do not count for this board.
        { points: rectangle(1200, 200, 1300, 300) },
        {
            isCircular: true,
            centerX: 300,
            centerY: -90,
            radius: 20,
            points: circle(300, -90, 20, 12)
        }
    ]
    const [piece, ...others] = PcbScene3dBoardPieces.resolve(outline, holes)

    assert.equal(others.length, 0)
    assert.equal(piece.outline, outline)
    assert.equal(piece.holes.length, 4)
    for (const kept of holes.slice(0, 4)) {
        assert.ok(piece.holes.includes(kept))
    }
})

test('a cutout that covers the whole board does not remove it', () => {
    const outline = rectangle(0, 0, 1000, 600)
    for (const points of [
        rectangle(0, 0, 1000, 600),
        rectangle(-50, -50, 1050, 650),
        // Only slivers along the edges would be left.
        rectangle(1, 1, 999, 599)
    ]) {
        const pieces = PcbScene3dBoardPieces.resolve(outline, [{ points }])
        assert.equal(pieces.length, 1)
        assert.ok(isInside(10, 10, pieces[0].outline))
    }
})

test('walls of plated ways are copper and those of others are not', () => {
    const plated = way(arc(600, 700, 200, 0, 180), 60).map((pad) => ({
        ...pad,
        sizeTopX: 300,
        sizeTopY: 120
    }))
    const { board, detail } = scene([
        ...plated,
        ...way(arc(1400, 700, 200, 0, 180), 60)
    ])
    const geometry = PcbScene3dBoardShapeFactory.buildGeometry(
        THREE,
        board,
        detail,
        toMiddle
    )
    const { array } = geometry.getAttribute('position')
    const lengths = { copperLeft: 0, edgeLeft: 0, copperRight: 0, edgeRight: 0 }
    for (const { start, count, materialIndex } of geometry.groups) {
        if (!materialIndex) continue
        for (let index = start * 3; index < (start + count) * 3; index += 9) {
            const [x, y] = [array[index] + 1000, array[index + 1] + 750]
            // Walls of the outline do not belong to a way.
            if (x < 1 || y < 1 || x > 1999 || y > 1499) continue
            const kind = materialIndex === 2 ? 'copper' : 'edge'
            lengths[kind + (x < 1000 ? 'Left' : 'Right')] += 1
        }
    }
    assert.ok(lengths.copperLeft > 100)
    assert.equal(lengths.edgeLeft, 0)
    assert.equal(lengths.copperRight, 0)
    assert.ok(lengths.edgeRight > 100)
})

test('no interior stands in the opening that drills share', () => {
    const holes = [
        hole(300, 300, 60),
        hole(600, 300, 60),
        hole(640, 300, 60),
        slot([900, 300], [1100, 300], 60),
        hole(900, 300, 60),
        hole(2000, 300, 60),
        hole(1300, 300, 60)
    ]
    const { board, detail } = scene(holes, {
        cutouts: [{ points: rectangle(1310, 200, 1500, 400) }]
    })
    const group = PcbScene3dDrillVoidFactory.buildGroup(
        THREE,
        detail,
        30,
        -30,
        toMiddle,
        { enabled: true, board }
    )
    assert.deepEqual(
        group.children.map(({ position }) => [position.x, position.y]),
        [[-700, -450]]
    )
})

test('no copper sleeve stands in the opening that drills share', () => {
    const pads = [
        [300, 300],
        [600, 300],
        [640, 300],
        // On the edge.
        [2000, 700]
    ].map(([x, y]) => ({
        ...hole(x, y, 60),
        sizeTopX: 100,
        sizeTopY: 100,
        sizeBottomX: 100,
        sizeBottomY: 100
    }))
    const group = PcbScene3dCopperDetailGroupBuilder.build(
        THREE,
        scene(pads),
        30,
        toMiddle
    )
    const depths = pads.map(() => 0)
    group.updateMatrixWorld(true)
    group.traverse((mesh) => {
        const position = mesh.geometry?.getAttribute('position')
        const point = new THREE.Vector3()
        for (let index = 0; index < (position?.count || 0); index += 1) {
            point.fromBufferAttribute(position, index)
            mesh.localToWorld(point)
            pads.forEach((pad, drill) => {
                const gap = distance(pad, point.x + 1000, point.y + 750)
                depths[drill] = Math.max(depths[drill], -gap)
            })
        }
    })
    const [alone, ...others] = depths
    assert.ok(alone > 2, 'the sleeve of a drill for itself stays')
    for (const depth of others) assert.ok(depth < 0.5, String(depth))
})

test('a line follows the edge of every piece', () => {
    const build = (holes) =>
        PcbScene3dRuntimeBoardMeshes.buildBoardOutline(
            THREE,
            scene(holes),
            toMiddle
        )
    const whole = build([hole(500, 500, 60)])
    assert.equal(whole.type, 'LineLoop')

    const parts = build(
        way(
            [
                [800, -100],
                [800, 1600]
            ],
            100
        )
    )
    const widths = parts.children.map((line) => {
        assert.equal(line.type, 'LineLoop')
        line.geometry.computeBoundingBox()
        const { min, max } = line.geometry.boundingBox
        return [Math.round(min.x + 1000), Math.round(max.x + 1000)]
    })
    // The larger piece comes first.
    assert.deepEqual(widths, [
        [850, 2000],
        [0, 750]
    ])
})

test('every piece of an exported board is a solid of its own', async () => {
    const whole = await exportBoard([hole(500, 500, 60)])
    assert.deepEqual(
        whole.map(({ name }) => name),
        ['board']
    )

    const parts = await exportBoard(
        way(
            [
                [800, -100],
                [800, 1600]
            ],
            100
        )
    )
    assert.deepEqual(
        parts.map(({ name }) => name),
        ['board-1', 'board-2']
    )
    const step = PcbAssemblyStepWriter.write({ meshes: parts })
    assert.equal(step.match(/MANIFOLD_SOLID_BREP/gu).length, 2)
})

test('drills on the edge of an exported board leave notches', async () => {
    const holes = [hole(0, 700, 200), hole(2000, 1500, 300), hole(700, 0, 90)]
    const { export: positions } = upperFaces(scene(holes))
    assert.deepEqual(compare(positions, holes), EXACT)
})

test('pads are open where several drills overlap', () => {
    for (const shapeTop of [1, 2, 3]) {
        const holes = Array.from({ length: 6 }, (_, index) =>
            hole(400 + index * 30, 500, 40)
        )
        const pad = { x: 475, y: 500, sizeTopX: 340, sizeTopY: 160, shapeTop }
        const group = PcbScene3dPadFactory.buildGroup(
            THREE,
            [pad, ...holes],
            0,
            (x, y) => ({ x, y })
        )
        group.updateMatrixWorld(true)
        const mesh = group.children[0].children[0]
        const geometry = mesh.geometry.index
            ? mesh.geometry.toNonIndexed()
            : mesh.geometry.clone()
        const positions = [
            ...geometry.applyMatrix4(mesh.matrixWorld).getAttribute('position')
                .array
        ]
        for (let x = 385; x <= 565; x += 6) {
            assert.equal(coverCount(positions, x, 500.3), 0, 'open at ' + x)
        }
        for (const [x, y] of [
            [475, 540],
            [475, 460],
            [350, 500],
            [600, 500]
        ]) {
            assert.ok(coverCount(positions, x + 0.1, y + 0.1) > 0)
        }
    }
})

test('both long sides of a slot are straight', () => {
    const pads = [slot([400, 300], [900, 300], 80)]
    const { board, detail } = scene(pads)
    const [path] = PcbScene3dBoardShapeFactory.buildShape(
        THREE,
        board,
        detail,
        (x, y) => ({ x, y })
    ).holes
    const [cutout] = PcbScene3dCopperDrillCutoutBuilder.resolve(
        { pads },
        (x, y) => ({ x, y })
    )
    for (const points of [path.getPoints(), cutout]) {
        for (const x of [402, 650, 898]) {
            assert.ok(isInside(x, 339.9, points))
            assert.ok(isInside(x, 260.1, points))
            assert.ok(!isInside(x, 340.1, points))
            assert.ok(!isInside(x, 259.9, points))
        }
    }
})

test('artwork keeps the room inside of a curved way', () => {
    const rings = way(arc(0, 0, 300, 0, 180), 40).map(
        ({ x, y, holeSlotLength, holeRotation }) => {
            const turn = (holeRotation * Math.PI) / 180
            return rectangle(
                -holeSlotLength / 2,
                -20,
                holeSlotLength / 2,
                20
            ).map((point) => ({
                x: x + point.x * Math.cos(turn) - point.y * Math.sin(turn),
                y: y + point.x * Math.sin(turn) + point.y * Math.cos(turn)
            }))
        }
    )
    const [ring, ...others] = PcbScene3dShapeHoleMerger.mergeOverlapping(rings)
    assert.equal(others.length, 0)
    assert.ok(isInside(0, 300, ring))
    assert.ok(!isInside(0, 150, ring))
})

test('thousands of slots of long ways are joined quickly', () => {
    const holes = Array.from({ length: 12 }, (_, row) =>
        Array.from({ length: 12 }, (_, column) =>
            way(
                arc(
                    150 + column * 140,
                    100 + row * 110,
                    70,
                    column % 2 ? 180 : 0,
                    column % 2 ? 360 : 180
                ),
                8
            )
        ).flat()
    ).flat()
    assert.ok(holes.length > 5000)

    const outline = rectangle(0, 0, 2000, 1500)
    const loops = holes.map((drill) => ({
        points: PcbScene3dCopperDrillCutoutBuilder.resolve(
            { pads: [drill] },
            (x, y) => ({ x, y })
        )[0]
    }))
    const start = performance.now()
    const pieces = PcbScene3dBoardPieces.resolve(outline, loops)
    const elapsed = performance.now() - start
    assert.equal(pieces.length, 1)
    assert.ok(pieces[0].holes.length < 150)
    assert.ok(elapsed < 10000, 'took ' + Math.round(elapsed) + ' ms')
})
