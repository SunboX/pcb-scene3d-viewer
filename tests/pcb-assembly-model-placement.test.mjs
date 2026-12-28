import assert from 'node:assert/strict'
import test from 'node:test'
import { BoxGeometry } from 'three'
import { AssemblyExportFixtures as Fixtures } from './helpers/AssemblyExportFixtures.mjs'
import { PcbScene3dPadFactory } from '../src/PcbScene3dPadFactory.mjs'
import { PcbScene3dExternalPlacementDefaults } from '../src/PcbScene3dExternalPlacementDefaults.mjs'

/**
 * Make a STEP loader result for a box offset from its model origin.
 * @param {number[]} center Box center in mils.
 * @param {number[]} [size] Edge lengths in mils.
 * @returns {object} Indexed STEP payload in inches.
 */
function solid(center, size = [60, 20, 40]) {
    const geometry = new BoxGeometry(...size)
    geometry.translate(...center).scale(0.001, 0.001, 0.001)
    return {
        positions: geometry.attributes.position.array,
        normals: geometry.attributes.normal.array,
        indices: geometry.index.array,
        color: [0.2, 0.2, 0.2]
    }
}

/**
 * Place the model in a board frame with Y down.
 * @param {object[]} shapes Bodies belonging to the same part.
 * @param {object} [options] Placement and model options.
 * @returns {object} Normalized scene.
 */
function board(shapes, { native = false, side = 'top', ...fields } = {}) {
    return Fixtures.scene({
        sourceFormat: 'altium',
        externalPlacements: [
            {
                designator: 'A1',
                mountSide: side,
                positionMil: { x: 120, y: 80, z: side === 'top' ? 30 : -30 },
                externalModel: {
                    name: 'part.step',
                    origin: 'embedded',
                    format: 'step',
                    preserveSourceOrigin: native,
                    preparedMeshPayloads: shapes
                },
                ...fields
            }
        ]
    })
}

/**
 * Export first and compare the complete vertex sets, independently of mesh
 * order, triangle indexing and minor float32 conversion differences.
 * @param {object} scene Board with one model.
 * @returns {Promise<number[][]>} Placed vertices in mils.
 */
async function compare(scene) {
    const input = structuredClone(scene)
    const { meshes, diagnostics } = await Fixtures.export(scene)
    assert.deepEqual(scene, input)
    assert.deepEqual(
        diagnostics.filter((d) => d.severity === 'warning'),
        []
    )
    const exported = meshes
        .filter((m) => m.name.startsWith('component-A1'))
        .flatMap((m) => m.vertices)
    assert.ok(exported.length)
    const shown = await Fixtures.shownVertices(scene)
    assert.ok(shown.length)
    for (const [source, target] of [
        [shown, exported],
        [exported, shown]
    ]) {
        for (const [x, y, z] of source) {
            assert.ok(
                target.some(
                    ([a, b, c]) => Math.hypot(x - a, y - b, z - c) < 0.001
                ),
                'unmatched vertex ' + [x, y, z].join(', ')
            )
        }
    }
    return exported
}

test('the first assembly export applies the embedded half-turn and preserves local offsets', async () => {
    const scene = board(
        [solid([100, 45, 75]), solid([120, 50, 80], [16, 8, 16])],
        {
            rotationDeg: 90,
            modelTransform: {
                rotationDeg: { x: -90 },
                offsetMil: { x: 4, y: 7, z: -3 }
            }
        }
    )
    const vertices = await compare(scene)
    // The correction acts in model axes before the footprint turns.
    const clearance = PcbScene3dExternalPlacementDefaults.defaultZClearanceMil()
    assert.ok(Math.abs(Math.max(...vertices.map((v) => v[0])) - 58) < 0.001)
    assert.ok(
        Math.abs(
            Math.min(...vertices.map((v) => v[2])) - (30 + clearance - 3)
        ) < 0.001
    )
})

test('inferred source offsets and axis corrections are shared on both sides', async () => {
    for (const side of ['top', 'bottom']) {
        await compare(
            board([solid([100, 30, -75])], {
                side,
                modelTransform: { rotationDeg: { x: -90 }, dxMil: 8, dyMil: 10 }
            })
        )
        await compare(
            board([solid([0, 5, 0])], {
                side,
                modelTransform: { rotationDeg: { x: 180 } }
            })
        )
        await compare(
            board([solid([0, 0, 45])], {
                side,
                modelTransform: { rotationDeg: { x: -90 } },
                projection: {
                    source: 'model-bounds',
                    boundsMil: { depth: 40, height: 20 }
                }
            })
        )
    }
})

test('an authored source frame keeps the insertion depth and orientation', async () => {
    const vertices = await compare(
        board([solid([100, 45, 75])], {
            native: true,
            modelTransform: { rotationDeg: { x: -90 }, dzMil: -6 }
        })
    )
    assert.ok(Math.abs(Math.min(...vertices.map((v) => v[0])) - 190) < 0.001)
    assert.ok(Math.abs(Math.min(...vertices.map((v) => v[2])) - 59) < 0.001)
})

test('the same copper supports the package in the assembly and the view', async () => {
    for (const side of ['top', 'bottom']) {
        const sign = side === 'top' ? 1 : -1
        const scene = board([solid([0, 0, 10], [14, 12, 20])], {
            side,
            native: true
        })
        const pad = {
            x: 120,
            y: 80,
            sizeMidX: 30,
            sizeMidY: 26,
            shapeMid: 2
        }
        scene.detail.pads = [pad]
        const vertices = await compare(scene)
        const face = PcbScene3dPadFactory.surfaceZ(scene.board, 0)
        assert.ok(
            Math.abs(Math.min(...vertices.map((v) => sign * v[2])) - face) <
                0.001
        )
        pad.y = -80
        const unsupported = await compare(scene)
        assert.ok(
            Math.abs(Math.min(...unsupported.map((v) => sign * v[2])) - 30) <
                0.001
        )
    }
})

test('a through pin stays in its hole when a shared housing stands on copper', async () => {
    const body = solid([0, 0, 9], [40, 35, 18])
    const pin = solid([0, 0, -40], [6, 6, 90])
    const joined = {
        positions: [...body.positions, ...pin.positions],
        normals: [...body.normals, ...pin.normals],
        indices: [
            ...body.indices,
            ...Array.from(pin.indices, (i) => i + body.positions.length / 3)
        ]
    }
    for (const side of ['top', 'bottom']) {
        const scene = board([joined], { side, native: true })
        scene.detail.pads = [
            {
                x: 120,
                y: 80,
                sizeMidX: 30,
                sizeMidY: 26,
                shapeMid: 2,
                holeDiameter: 14,
                isPlated: true
            }
        ]
        const vertices = await compare(scene)
        const face = PcbScene3dPadFactory.surfaceZ(scene.board, 0)
        const sign = side === 'top' ? 1 : -1
        assert.ok(
            Math.abs(
                Math.min(...vertices.map((v) => sign * v[2])) + 85 - face
            ) < 0.001
        )
    }
})

test('a companion model with a floating file origin lands on the same copper', async () => {
    const scene = board([solid([0, 0, 45], [20, 12, 30])])
    const [placement] = scene.externalPlacements
    placement.externalModel.origin = 'session'
    scene.externalPlacements = []
    scene.components = [
        {
            ...placement,
            positionMil: { x: 120, y: 80, z: 45 },
            body: { sizeMil: { height: 30 } }
        }
    ]
    scene.detail.pads = [
        { x: 120, y: 80, sizeTopX: 40, sizeTopY: 26, shapeTop: 2 }
    ]
    const vertices = await compare(scene)
    const face = PcbScene3dPadFactory.surfaceZ(scene.board, 0)
    assert.ok(Math.abs(Math.min(...vertices.map((v) => v[2])) - face) < 0.001)
})
