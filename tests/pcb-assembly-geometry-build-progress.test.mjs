import assert from 'node:assert/strict'
import test from 'node:test'
import {
    PcbAssemblyGeometryBuildProgress,
    PcbAssemblyGeometryBuilder,
    PcbAssemblyMeshUtils
} from '../src/scene3d.mjs'

/**
 * Builds a small fake board with at least one primitive for every assembly
 * build stage, including both silkscreen sides, paste, and one external model.
 * @returns {object}
 */
function createStagedScene() {
    return {
        board: {
            widthMil: 400,
            heightMil: 300,
            thicknessMil: 62,
            centerX: 200,
            centerY: 150,
            segments: [
                { type: 'line', x1: 0, y1: 0, x2: 400, y2: 0 },
                { type: 'line', x1: 400, y1: 0, x2: 400, y2: 300 },
                { type: 'line', x1: 400, y1: 300, x2: 0, y2: 300 },
                { type: 'line', x1: 0, y1: 300, x2: 0, y2: 0 }
            ]
        },
        detail: {
            tracks: [
                { layer: 'top', x1: 20, y1: 20, x2: 120, y2: 20, width: 10 },
                { layer: 'bottom', x1: 20, y1: 60, x2: 120, y2: 60, width: 10 }
            ],
            arcs: [
                {
                    layer: 'top',
                    x: 200,
                    y: 100,
                    radius: 30,
                    width: 8,
                    startAngle: 0,
                    endAngle: 90
                }
            ],
            fills: [{ layer: 'top', x1: 250, y1: 200, x2: 310, y2: 240 }],
            polygons: [
                {
                    layer: 'bottom',
                    points: [
                        [250, 20],
                        [310, 20],
                        [310, 60],
                        [250, 60]
                    ]
                }
            ],
            pads: [
                {
                    x: 80,
                    y: 150,
                    shapeTop: 2,
                    shapeBottom: 2,
                    sizeTopX: 40,
                    sizeTopY: 20,
                    sizeBottomX: 40,
                    sizeBottomY: 20
                }
            ],
            vias: [{ x: 150, y: 220, diameter: 24, holeDiameter: 12 }],
            copperTexts: [
                { layer: 'top', x: 40, y: 250, height: 25, text: 'C1' }
            ],
            silkscreen: {
                top: {
                    tracks: [
                        { x1: 10, y1: 280, x2: 90, y2: 280, width: 6 },
                        { x1: 10, y1: 290, x2: 90, y2: 290, width: 6 }
                    ],
                    arcs: [
                        {
                            x: 330,
                            y: 150,
                            radius: 20,
                            width: 6,
                            startAngle: 0,
                            endAngle: 180
                        }
                    ],
                    fills: [
                        {
                            points: [
                                [340, 250],
                                [370, 250],
                                [370, 270],
                                [340, 270]
                            ]
                        }
                    ],
                    texts: [{ x: 120, y: 260, height: 20, text: 'S1' }]
                },
                bottom: {
                    tracks: [{ x1: 10, y1: 10, x2: 90, y2: 10, width: 6 }],
                    arcs: [
                        {
                            x: 330,
                            y: 60,
                            radius: 20,
                            width: 6,
                            startAngle: 180,
                            endAngle: 360
                        }
                    ],
                    fills: [
                        {
                            points: [
                                [340, 20],
                                [370, 20],
                                [370, 40],
                                [340, 40]
                            ]
                        }
                    ],
                    texts: [{ x: 120, y: 30, height: 20, text: 'S2' }]
                }
            },
            paste: {
                top: {
                    fills: [
                        { x1: 60, y1: 140, x2: 100, y2: 160 },
                        { x1: 140, y1: 140, x2: 180, y2: 160 }
                    ]
                },
                bottom: {
                    fills: [{ x1: 60, y1: 140, x2: 100, y2: 160 }]
                }
            }
        },
        externalPlacements: [
            {
                designator: 'U1',
                mountSide: 'top',
                rotationDeg: 0,
                positionMil: { x: 0, y: 0, z: 38 },
                modelTransform: null,
                externalModel: { format: 'step', name: 'fake-part.step' }
            }
        ]
    }
}

/**
 * Creates a fake external model loader returning one small box.
 * @returns {() => Promise<object>}
 */
function createModelMeshLoader() {
    return async () =>
        PcbAssemblyMeshUtils.box('component-body', {
            width: 10,
            depth: 10,
            height: 10
        })
}

/**
 * Describes one expected counted progress event without its percentage.
 * @param {string} message Expected English message.
 * @param {string} stage Expected stage id.
 * @param {number} completed Expected 1-based index of the item just built.
 * @param {number} total Expected length of the item list.
 * @returns {{ message: string, stage: string, completed: number, total: number }}
 */
function counted(message, stage, completed, total) {
    return { message, stage, completed, total }
}

/**
 * Removes the percentage from recorded progress events.
 * @param {object[]} events Recorded progress events.
 * @returns {object[]}
 */
function withoutValues(events) {
    return events.map(({ value, ...event }) => event)
}

test('PcbAssemblyGeometryBuildProgress forwards stage fields beside the message', async () => {
    const events = []
    const progress = new PcbAssemblyGeometryBuildProgress({
        totalUnits: 4,
        startValue: 0,
        endValue: 100,
        onProgress: (event) => events.push(event)
    })

    await progress.advance(1, 'Building board substrate', { stage: 'board' })
    await progress.advance(1, 'Building vias 1/2', {
        stage: 'vias',
        completed: 1,
        total: 2
    })
    await progress.advance(1, 'Building vias 2/2', {
        stage: 'vias',
        completed: 2,
        total: 2
    })
    await progress.finish('Geometry meshes ready', { stage: 'complete' })

    assert.deepEqual(events, [
        { value: 25, message: 'Building board substrate', stage: 'board' },
        {
            value: 50,
            message: 'Building vias 1/2',
            stage: 'vias',
            completed: 1,
            total: 2
        },
        {
            value: 75,
            message: 'Building vias 2/2',
            stage: 'vias',
            completed: 2,
            total: 2
        },
        { value: 100, message: 'Geometry meshes ready', stage: 'complete' }
    ])
})

test('PcbAssemblyGeometryBuildProgress omits stage fields that are not given', async () => {
    const events = []
    const progress = new PcbAssemblyGeometryBuildProgress({
        totalUnits: 5,
        startValue: 0,
        endValue: 100,
        onProgress: (event) => events.push(event)
    })

    await progress.advance(1, 'Building board substrate')
    await progress.advance(1, 'Building vias 1/3', {
        stage: undefined,
        completed: 1,
        total: undefined
    })
    await progress.advance(1, 'Building vias 2/3', null)
    await progress.advance(1, 'Building vias 3/3', {
        stage: '',
        completed: '3',
        total: Number.NaN
    })
    await progress.finish('Geometry meshes ready')

    assert.deepEqual(withoutValues(events), [
        { message: 'Building board substrate' },
        { message: 'Building vias 1/3', completed: 1 },
        { message: 'Building vias 2/3' },
        { message: 'Building vias 3/3' },
        { message: 'Geometry meshes ready' }
    ])
    assert.deepEqual(Object.keys(events[0]), ['value', 'message'])
    assert.deepEqual(Object.keys(events[1]), ['value', 'message', 'completed'])
    assert.equal(
        events.some((event) => Object.values(event).includes(undefined)),
        false
    )
})

test('PcbAssemblyGeometryBuildProgress emits stage fields only when the integer value changes', async () => {
    const events = []
    const progress = new PcbAssemblyGeometryBuildProgress({
        totalUnits: 1000,
        startValue: 10,
        endValue: 72,
        onProgress: (event) => events.push(event)
    })

    await progress.advance(1, 'Building copper tracks 1/2', {
        stage: 'copper-tracks',
        completed: 1,
        total: 2
    })
    await progress.advance(1, 'Building copper tracks 2/2', {
        stage: 'copper-tracks',
        completed: 2,
        total: 2
    })
    await progress.finish('Geometry meshes ready', { stage: 'complete' })

    assert.deepEqual(events, [
        {
            value: 10,
            message: 'Building copper tracks 1/2',
            stage: 'copper-tracks',
            completed: 1,
            total: 2
        },
        { value: 72, message: 'Geometry meshes ready', stage: 'complete' }
    ])
})

test('PcbAssemblyGeometryBuilder reports every build stage with item counts beside unchanged messages', async () => {
    const scene = createStagedScene()
    const events = []
    const progress = PcbAssemblyGeometryBuildProgress.create(
        scene,
        (event) => events.push(event),
        { startValue: 0, endValue: 100 }
    )

    const geometry = await PcbAssemblyGeometryBuilder.build(scene, {
        modelMeshLoader: createModelMeshLoader(),
        progress
    })

    assert.deepEqual(withoutValues(events), [
        { message: 'Building board substrate', stage: 'board' },
        counted('Building copper tracks 1/2', 'copper-tracks', 1, 2),
        counted('Building copper tracks 2/2', 'copper-tracks', 2, 2),
        counted('Building copper arcs 1/1', 'copper-arcs', 1, 1),
        counted('Building copper fills 1/2', 'copper-fills', 1, 2),
        counted('Building copper fills 2/2', 'copper-fills', 2, 2),
        counted('Building pads 1/1', 'pads', 1, 1),
        counted('Building pads 1/1', 'pads', 1, 1),
        counted('Building vias 1/1', 'vias', 1, 1),
        counted('Building copper labels 1/1', 'copper-texts', 1, 1),
        counted('Building silkscreen tracks 1/2', 'silkscreen-tracks', 1, 2),
        counted('Building silkscreen tracks 2/2', 'silkscreen-tracks', 2, 2),
        counted('Building silkscreen arcs 1/1', 'silkscreen-arcs', 1, 1),
        counted('Building silkscreen fills 1/1', 'silkscreen-fills', 1, 1),
        counted('Building silkscreen labels 1/1', 'silkscreen-texts', 1, 1),
        counted('Building silkscreen tracks 1/1', 'silkscreen-tracks', 1, 1),
        counted('Building silkscreen arcs 1/1', 'silkscreen-arcs', 1, 1),
        counted('Building silkscreen fills 1/1', 'silkscreen-fills', 1, 1),
        counted('Building silkscreen labels 1/1', 'silkscreen-texts', 1, 1),
        counted('Building solder paste 1/2', 'paste', 1, 2),
        counted('Building solder paste 2/2', 'paste', 2, 2),
        counted('Building solder paste 1/1', 'paste', 1, 1),
        counted('Loading component models 1/1', 'models', 1, 1),
        { message: 'Geometry meshes ready', stage: 'complete' }
    ])
    assert.equal(
        events.every(
            (event, index) =>
                index === 0 || event.value > events[index - 1].value
        ),
        true
    )
    assert.equal(events.at(-1).value, 100)
    assert.ok(geometry.meshes.some((mesh) => mesh.name === 'component-U1'))
})
