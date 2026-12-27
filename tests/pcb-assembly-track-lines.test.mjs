import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbAssemblyTrackLines } from '../src/PcbAssemblyTrackLines.mjs'

/**
 * Builds a track.
 * @param {number} x1 Start.
 * @param {number} y1 Start.
 * @param {number} x2 End.
 * @param {number} y2 End.
 * @param {object} [fields] Fields that differ.
 * @returns {object}
 */
function track(x1, y1, x2, y2, fields = {}) {
    return { x1, y1, x2, y2, width: 10, ...fields }
}

/**
 * Lists the pieces of a closed line around a rectangle with round corners, as
 * boards state them.
 * @param {number} x Middle.
 * @param {number} y Middle.
 * @param {object} [fields] Fields of each piece.
 * @returns {object[]}
 */
function roundRectangle(x, y, fields = {}) {
    const points = Array.from({ length: 28 }, (_, index) => {
        const corner = Math.floor(index / 7)
        const angle = ((corner + (index % 7) / 6) * Math.PI) / 2
        return [
            x + (corner % 3 ? -60 : 60) + 20 * Math.cos(angle),
            y + (corner > 1 ? -30 : 30) + 20 * Math.sin(angle)
        ]
    })
    return points.map((point, index) =>
        track(...point, ...points[(index + 1) % points.length], fields)
    )
}

/**
 * Counts the areas of the line that each track begins.
 * @param {object[]} tracks Tracks.
 * @param {(track: object) => unknown} [faceOf] Names the board face of a track.
 * @returns {number[]} Zero for tracks that belong to a line before them.
 */
function countAreas(tracks, faceOf) {
    const lines = new PcbAssemblyTrackLines(tracks, faceOf)
    return tracks.map((_, index) => lines.take(index).length)
}

/**
 * Builds the bodies of an exported board.
 * @param {object} detail Copper and silkscreen.
 * @param {object} [progress] Hears about each step.
 * @returns {Promise<object[]>}
 */
async function buildBodies(detail, progress) {
    const { meshes } = await PcbAssemblyGeometryBuilder.build(
        {
            board: {
                minX: -200,
                minY: -200,
                widthMil: 400,
                heightMil: 400,
                centerX: 0,
                centerY: 0,
                thicknessMil: 63
            },
            detail
        },
        { includeModels: false, progress }
    )
    return meshes.filter(({ name }) => name !== 'board')
}

test('Tracks whose ends meet are one line in any order and direction', () => {
    assert.deepEqual(
        countAreas([
            track(100, 0, 100, 50),
            track(0, 0, 50, 0),
            // A line of its own.
            track(0, 80, 50, 80),
            track(100, 0, 50, 0),
            track(100, 50, 150, 90)
        ]),
        [1, 0, 1, 0, 0]
    )
})

test('Ends that differ by the rounding of computed numbers meet', () => {
    assert.deepEqual(
        countAreas([
            // The product is a little less than 435.
            track(0, 0, 4.35 * 100, 100 / 3),
            track(435, 33.333333, 500, 33.3333)
        ]),
        [1, 0]
    )
})

test('Tracks of other widths or board faces do not continue a line', () => {
    const tracks = [
        track(0, 0, 50, 0),
        track(50, 0, 50, 50, { width: 12 }),
        track(50, 0, 50, 50, { face: 'bottom' }),
        track(50, 0, 90, 50),
        track(90, 50, 90, 90, { face: 'inner' })
    ]
    assert.deepEqual(
        countAreas(tracks, ({ face = 'top' }) =>
            face === 'inner' ? null : face
        ),
        [1, 1, 1, 0, 0]
    )
})

test('Two lines run through a place where four tracks meet', () => {
    assert.deepEqual(
        countAreas([
            track(0, 0, 50, 0),
            track(50, 0, 100, 0),
            track(50, -50, 50, 0),
            track(50, 0, 50, 50)
        ]),
        [1, 0, 1, 0]
    )
})

test('Dots at the ends of a line and repeated tracks add nothing', () => {
    assert.deepEqual(
        countAreas([
            track(0, 0, 0, 0),
            track(0, 0, 50, 0),
            track(50, 0, 0, 0),
            track(50, 0, 90, 40),
            track(90, 40, 90, 40),
            track(300, 0, 300, 0),
            track(300, 0, 300, 0)
        ]),
        [0, 1, 0, 0, 0, 1, 0]
    )
})

test('A track that names holes keeps an area of its own', () => {
    const hole = [
        { x: 72, y: -2 },
        { x: 76, y: -2 },
        { x: 76, y: 2 },
        { x: 72, y: 2 }
    ]
    const tracks = [
        track(0, 0, 50, 0),
        track(50, 0, 100, 0, { holes: [hole] }),
        track(50, 0, 50, 50)
    ]
    const lines = new PcbAssemblyTrackLines(tracks)
    const [line, drilled, rest] = tracks.map((_, index) => lines.take(index))

    assert.equal(line[0].holes.length, 0)
    assert.equal(drilled.length, 1)
    assert.equal(drilled[0].holes.length, 1)
    assert.deepEqual(rest, [])
})

test('Fields that a track does not state have their usual values', () => {
    const lines = new PcbAssemblyTrackLines([
        { startX: 10, startY: 20, endX: 30, endY: 20 },
        { x1: 30, y1: 20 },
        { x1: 80, y1: 80, width: 0 }
    ])
    const [[line], none, [dot]] = [0, 1, 2].map((index) => lines.take(index))
    const boundsOf = ({ outer }) =>
        [0, 1].flatMap((axis) => {
            const values = outer.map((point) => point[axis])
            return [Math.min(...values), Math.max(...values)]
        })

    assert.deepEqual(none, [])
    for (const [area, expected] of [
        [line, [9.5, 30.5, 19.5, 20.5]],
        [dot, [79.5, 80.5, 79.5, 80.5]]
    ]) {
        boundsOf(area).forEach((value, index) =>
            assert.ok(Math.abs(value - expected[index]) < 1e-9)
        )
    }
})

test('A round line of an exported board is one body with its first name', async () => {
    const steps = []
    const outline = roundRectangle(0, 0)
    const bodies = await buildBodies(
        {
            tracks: [
                ...roundRectangle(0, 0, { layerId: 1 }),
                ...roundRectangle(0, 0, { layerId: 32 })
            ],
            silkscreen: {
                top: { tracks: [track(-150, -150, 150, -150), ...outline] },
                bottom: { tracks: outline }
            }
        },
        { advance: async (_, __, step) => steps.push(step?.stage) }
    )

    assert.deepEqual(
        bodies.map(({ name }) => name),
        [
            'copper-top-track-1',
            'copper-bottom-track-29',
            'silkscreen-top-track-1',
            'silkscreen-top-track-2',
            'silkscreen-bottom-track-1'
        ]
    )
    // Tracks that belong to a line still count as done.
    assert.equal(steps.filter((stage) => stage === 'copper-tracks').length, 56)
})

test('Holes of the board go through the lines', async () => {
    const [plain] = await buildBodies({
        tracks: [track(-100, 0, 0, 0), track(0, 0, 0, 100)]
    })
    const [drilled, ...others] = await buildBodies({
        tracks: [track(-100, 0, 0, 0), track(0, 0, 0, 100)],
        // A hole within the bend, and one that parts the line.
        pads: [
            { x: 0, y: 0, holeDiameter: 4 },
            { x: 0, y: 60, holeDiameter: 20 }
        ]
    })

    assert.equal(plain.name, 'copper-top-track-1')
    assert.equal(drilled.name, 'copper-top-track-1-island-1')
    assert.equal(others[0].name, 'copper-top-track-1-island-2')
    for (const { vertices } of [drilled, others[0]]) {
        for (const [x, y] of vertices) {
            assert.ok(Math.hypot(x, y) > 1.99, x + ' ' + y)
            assert.ok(Math.hypot(x, y - 60) > 9.9, x + ' ' + y)
        }
    }
})
