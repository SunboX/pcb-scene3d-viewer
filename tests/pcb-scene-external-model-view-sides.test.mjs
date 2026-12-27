import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dExternalModels } from '../src/PcbScene3dExternalModels.mjs'
import { PcbScene3dViewScale } from '../src/PcbScene3dViewScale.mjs'

const PRESETS = ['top', 'isometric', 'bottom']
const ANCHOR = { x: 40, y: 70 }

// The corners of an angle: one long leg along x and a short one along y, so
// that a turned or mirrored model never looks like the right one.
const ANGLE_CORNERS = [
    [0, 0, 0],
    [0.3, 0, 0],
    [0, 0.1, 0]
]

/**
 * Loads one placement of the angle model.
 * @param {{ mountSide?: string, rotationDeg?: number, origin?: string }} placement Placement values.
 * @param {{ x: number, y: number, z: number }} viewScale Scale of the view that is open while the model loads.
 * @returns {Promise<THREE.Group>}
 */
async function loadAngle(placement, viewScale) {
    const mountSide = placement.mountSide || 'top'
    const externalModelsGroup = new THREE.Group()
    const diagnostics = await PcbScene3dExternalModels.loadIntoScene({
        three: THREE,
        sceneDescription: {
            externalPlacements: [
                {
                    designator: 'U1',
                    mountSide,
                    rotationDeg: placement.rotationDeg || 0,
                    positionMil: {
                        ...ANCHOR,
                        z: mountSide === 'bottom' ? -31.5 : 31.5
                    },
                    modelTransform: {
                        rotationDeg: { x: 0, y: 0, z: 0 },
                        offsetMil: { x: 0, y: 0, z: 0 },
                        scale: { x: 1, y: 1, z: 1 }
                    },
                    externalModel: {
                        origin: placement.origin || 'session',
                        name: 'angle.step',
                        format: 'step',
                        payloadText: 'ISO-10303-21;',
                        sourceStream: 'Models/angle'
                    }
                }
            ]
        },
        externalModelsGroup,
        modelViewScale: viewScale,
        stepLoader: {
            async loadModel() {
                return {
                    meshPayloads: [
                        {
                            name: 'body',
                            color: [0.2, 0.2, 0.2],
                            positions: ANGLE_CORNERS.flat(),
                            normals: [],
                            indices: [0, 1, 2],
                            faceColors: []
                        }
                    ]
                }
            }
        }
    })

    assert.deepEqual(diagnostics, [])
    return externalModelsGroup
}

/**
 * Lists where the corners of the loaded model lie on the board, seen from the
 * anchor of the part.
 * @param {THREE.Group} externalModelsGroup Loaded models.
 * @returns {number[][]}
 */
function cornersOnBoard(externalModelsGroup) {
    const corners = []
    externalModelsGroup.updateMatrixWorld(true)
    externalModelsGroup.traverse((node) => {
        const position = node.geometry?.attributes?.position
        for (let index = 0; index < (position?.count || 0); index += 1) {
            const corner = new THREE.Vector3()
                .fromBufferAttribute(position, index)
                .applyMatrix4(node.matrixWorld)
            corners.push([
                Math.round(corner.x - ANCHOR.x) + 0,
                Math.round(corner.y - ANCHOR.y) + 0
            ])
        }
    })
    return corners
}

for (const [name, placement, expected] of [
    // The board counts y down, so a leg that points up has a negative y.
    [
        'on the top',
        {},
        [
            [0, 0],
            [300, 0],
            [0, -100]
        ]
    ],
    [
        'turned by 90 degrees on the top',
        { rotationDeg: 90 },
        [
            [0, 0],
            [0, -300],
            [-100, 0]
        ]
    ],
    ['on the bottom', { mountSide: 'bottom' }, null],
    [
        'turned by 30 degrees on the bottom',
        { mountSide: 'bottom', rotationDeg: 30 },
        null
    ],
    ['embedded in the board file', { origin: 'embedded' }, null]
]) {
    test(`a model ${name} keeps its place on the board in every view`, async () => {
        const topScale = PcbScene3dViewScale.resolve('top')
        const right =
            expected || cornersOnBoard(await loadAngle(placement, topScale))

        for (const opened of PRESETS) {
            const group = await loadAngle(
                placement,
                PcbScene3dViewScale.resolve(opened)
            )
            assert.deepEqual(cornersOnBoard(group), right, `opened: ${opened}`)

            for (const next of PRESETS) {
                PcbScene3dExternalModels.applyViewCompensation(
                    group,
                    PcbScene3dViewScale.resolve(next)
                )
                assert.deepEqual(
                    cornersOnBoard(group),
                    right,
                    `${opened} to ${next}`
                )
            }
        }
    })
}

test('a model on a board that counts y up is never mirrored', async () => {
    const sceneDescription = { yAxis: 'up' }

    for (const preset of PRESETS) {
        const viewScale = PcbScene3dViewScale.resolve(preset, sceneDescription)
        assert.deepEqual(viewScale, { x: 1, y: 1, z: 1 })
        assert.deepEqual(cornersOnBoard(await loadAngle({}, viewScale)), [
            [0, 0],
            [300, 0],
            [0, 100]
        ])
    }
})
