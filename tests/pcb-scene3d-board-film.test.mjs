import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dRuntimeBoardMeshes } from '../src/PcbScene3dRuntimeBoardMeshes.mjs'
import { PcbScene3dBoardSolderMaskFactory } from '../src/PcbScene3dBoardSolderMaskFactory.mjs'
import { PcbScene3dGeometryTransfer } from '../src/PcbScene3dGeometryTransfer.mjs'
import { PcbScene3dSurfaceStack } from '../src/PcbScene3dSurfaceStack.mjs'

const edgeColor = 0xc3ac77
const core = new THREE.Color(edgeColor).multiplyScalar(0.3).getHex()
const mask = 0x14325e
const thickness = 32
const half = thickness / 2
const rise = PcbScene3dSurfaceStack.mask

/** Renders the two generated board layers on a small synthetic contour. */
function build(detail, assembly = false) {
    const scene = {
        sourceFormat: 'altium',
        board: {
            widthMil: 200,
            heightMil: 140,
            thicknessMil: thickness,
            edgeColor,
            surfaceColor: 0x17396b
        },
        boardAssemblyModel: assembly ? {} : null,
        detail
    }
    const root = new THREE.Group()
    const normalize = (x, y) => ({ x: x - 10, y: y + 5 })
    root.add(
        PcbScene3dRuntimeBoardMeshes.buildBoardMesh(THREE, scene, normalize)
    )
    root.add(
        PcbScene3dBoardSolderMaskFactory.buildGroup(THREE, scene, normalize)
    )
    root.updateMatrixWorld(true)
    return root
}

/** Intersects the actual visible triangles in the board group. */
function cast(root, origin, direction) {
    const ray = new THREE.Raycaster(
        new THREE.Vector3(...origin),
        new THREE.Vector3(...direction)
    )
    const [hit] = ray.intersectObject(root, true)
    if (!hit) return null
    const material = hit.object.material
    const color = (
        Array.isArray(material) ? material[hit.face.materialIndex] : material
    ).color.getHex()
    return { point: hit.point, color, mesh: hit.object }
}

/** Checks the uppermost visible plane and its finish from either side. */
function check(root, side, x, y, color) {
    const hit = cast(root, [x, y, side * 100], [0, 0, -side])
    if (color === null) return assert.equal(hit, null)
    assert.equal(hit?.color, color, 'surface at ' + [side, x, y])
    const z = side * (half + (color === mask ? rise : 0))
    assert.ok(
        Math.abs(hit.point.z - z) < 1e-4,
        'expected ' + z + ', found ' + hit.point.z
    )
}

/** Narrow positive clearances get a graded lacquer edge below the copper. */
function taperHeight(root, side, x, y) {
    const hit = cast(root, [x, y, side * 100], [0, 0, -side])
    assert.equal(hit.color, mask)
    assert.equal(hit.mesh.name, 'solder-mask-taper')
    assert.ok(hit.mesh.material.vertexColors)
    const h = side * hit.point.z - half
    assert.ok(h > 0 && h < rise)
    return h
}

for (const assembly of [false, true]) {
    const kind = assembly ? 'assembly' : 'generated board'
    test(
        kind +
            ' closes the raised solder mask against the original core on both sides',
        () => {
            const board = build(
                { vias: [{ x: 10, y: -5, holeDiameter: 12 }] },
                assembly
            )
            for (const sign of [-1, 1]) {
                check(board, sign, 0, 0, null)
                check(board, sign, 8, 0, mask)
                check(board, sign, 101, 0, null)
                const rim = cast(
                    board,
                    [110, 0, sign * (half + rise / 2)],
                    [-1, 0, 0]
                )
                assert.equal(rim?.color, mask)
                assert.equal(rim.point.x, 100)
                const edge = cast(
                    board,
                    [110, 0, sign * (half - rise / 2)],
                    [-1, 0, 0]
                )
                assert.equal(edge.color, edgeColor)
                assert.equal(edge.point.x, 100)
            }
        }
    )
    test(
        kind +
            ' opens bare windows and tapers narrow clearances on their authored face',
        () => {
            const board = build(
                {
                    pads: [
                        {
                            x: 10,
                            y: -5,
                            sizeTopX: 28,
                            sizeTopY: 10,
                            shapeTop: 2,
                            rotation: 90,
                            offsetTopX: 6,
                            isSolderMaskOnly: true
                        },
                        {
                            x: 50,
                            y: -5,
                            sizeBottomX: 20,
                            sizeBottomY: 20,
                            shapeBottom: 2,
                            hasTopSolderMaskOpening: false,
                            hasBottomSolderMaskOpening: true,
                            effectiveSolderMaskExpansion: 3,
                            solderMaskExpansion: 10
                        },
                        {
                            x: -40,
                            y: -5,
                            sizeTopX: 20,
                            sizeTopY: 20,
                            shapeTop: 2,
                            effectiveSolderMaskExpansion: 5,
                            hasTopSolderMaskOpening: false
                        }
                    ]
                },
                assembly
            )
            check(board, 1, 0, 18, core)
            check(board, 1, 0, -10, mask)
            check(board, 1, 6, 8, mask)
            check(board, -1, 0, 18, mask)
            assert.ok(
                taperHeight(board, -1, 52, 0) > taperHeight(board, -1, 50.2, 0)
            )
            check(board, -1, 55, 0, mask)
            check(board, 1, 52, 0, mask)
            check(board, 1, -38, 0, mask)
            const rim = cast(board, [0, 8, half + rise / 2], [1, 0, 0])
            assert.equal(rim.color, mask)
            assert.equal(rim.point.x, 5)
        }
    )
}

test('overlapping mask clearances preserve drilled apertures and tented opposite faces', () => {
    const board = build({
        vias: [
            {
                x: 10,
                y: -5,
                diameter: 20,
                holeDiameter: 10,
                isTentingTop: false,
                isTentingBottom: true,
                solderMaskExpansion: 5
            }
        ],
        pads: [
            {
                x: 26,
                y: -5,
                sizeTopX: 12,
                sizeTopY: 12,
                shapeTop: 2,
                effectiveSolderMaskExpansion: 2
            }
        ]
    })
    for (const sign of [-1, 1]) check(board, sign, 0, 0, null)
    taperHeight(board, 1, -12, 0)
    check(board, 1, -16, 0, mask)
    taperHeight(board, 1, 11, 0)
    taperHeight(board, 1, 23, 0)
    check(board, -1, 11, 0, mask)
})

test('an aperture covering an entire face leaves the board and its other mask intact', () => {
    const board = build({
        pads: [
            {
                x: 10,
                y: -5,
                sizeTopX: 220,
                sizeTopY: 160,
                shapeTop: 2,
                isSolderMaskOnly: true
            }
        ]
    })
    check(board, 1, 0, 0, core)
    check(board, -1, 0, 0, mask)
})

test('a transferred film shades only the exposed core and keeps the lower mask after switching to bottom', () => {
    const source = build(
        {
            pads: [
                {
                    x: 10,
                    y: -5,
                    sizeBottomX: 16,
                    sizeBottomY: 16,
                    shapeBottom: 2,
                    isSolderMaskOnly: true
                }
            ]
        },
        true
    )
    const { payload, transferables } =
        PcbScene3dGeometryTransfer.serialize(source)
    const board = PcbScene3dGeometryTransfer.deserialize(
        THREE,
        structuredClone(payload, { transfer: transferables })
    )
    PcbScene3dRuntimeBoardMeshes.applyBoardFaceSide(THREE, board, 'bottom', {
        boardAssemblyModel: {}
    })
    board.updateMatrixWorld(true)
    check(board, -1, 0, 0, core)
    check(board, -1, 9, 0, mask)
    check(board, 1, 0, 0, mask)
    assert.equal(cast(board, [110, 0, 0], [-1, 0, 0]).color, edgeColor)
    const material = board.children[0].material.find(
        (entry) => entry.color.getHex() === core
    )
    assert.ok(material.roughness > 0.75)
    assert.equal(material.metalness, 0)
})
