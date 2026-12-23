import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dCopperTextFactory } from '../src/PcbScene3dCopperTextFactory.mjs'
import { PcbScene3dSilkscreenChunkedFactory } from '../src/PcbScene3dSilkscreenChunkedFactory.mjs'
import { PcbScene3dSilkscreenCopperCutoutBuilder } from '../src/PcbScene3dSilkscreenCopperCutoutBuilder.mjs'
import { PcbScene3dSilkscreenCutoutContext } from '../src/PcbScene3dSilkscreenCutoutContext.mjs'
import { MeshFixtures } from './helpers/MeshFixtures.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const { borderDistance, circle, isInside, random, rectangle } = PolygonFixtures
/** Fills are drawn a little larger, so that no gaps are seen between them. */
const FILL_SEAM_MIL = 0.75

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
 * Builds the artwork of the top side.
 * @param {object} top Artwork with its cutouts.
 * @returns {Promise<any>}
 */
function buildArtwork(top) {
    return PcbScene3dSilkscreenChunkedFactory.buildGroup(
        THREE,
        { top },
        10,
        -10,
        samePoint
    )
}

/**
 * Creates a function that tells how far a point is from the axis of a track.
 * @param {object} track Track.
 * @returns {(x: number, y: number) => number}
 */
function trackDistance({ x1, y1, x2, y2 }) {
    const axis = PolygonFixtures.ring(x1, y1, x2, y2)
    return (x, y) => borderDistance(x, y, axis)
}

/**
 * Finds the points that artwork covers as seen from above.
 * @param {any} group Built artwork.
 * @param {{ x: number, y: number }[]} points Points.
 * @returns {boolean[]}
 */
function findCovered(group, points) {
    return MeshFixtures.seenFromAbove(group, points).map(Boolean)
}

/**
 * Builds made-up artwork that crosses a lot of drills and pads.
 * @returns {{ fills: object[], tracks: object[], arcs: object[], drillCutouts: object[][], copperCutouts: object[][] }}
 */
function createArtwork() {
    const next = random(21)
    const place = () => 20 + next() * 360
    return {
        fills: Array.from({ length: 12 }, () => {
            const [x, y] = [place(), place()]
            return { x1: x, y1: y, x2: x + 60, y2: y + 25 }
        }),
        tracks: Array.from({ length: 90 }, () => {
            const [x, y, angle] = [place(), place(), next() * 7]
            return {
                x1: x,
                y1: y,
                x2: x + Math.cos(angle) * 50,
                y2: y + Math.sin(angle) * 50,
                width: 3 + next() * 5
            }
        }),
        arcs: Array.from({ length: 12 }, () => ({
            x: place(),
            y: place(),
            radius: 20,
            startAngle: 0,
            endAngle: 360,
            width: 4
        })),
        drillCutouts: Array.from({ length: 120 }, () =>
            circle(place(), place(), 3 + next() * 6, 24, next())
        ),
        copperCutouts: Array.from({ length: 80 }, () => {
            const [x, y] = [place(), place()]
            return rectangle(x, y, x + 4 + next() * 20, y + 4 + next() * 9)
        })
    }
}

test('artwork stops at the border of every drill and pad it crosses', async () => {
    const artwork = createArtwork()
    const cutouts = [...artwork.drillCutouts, ...artwork.copperCutouts]
    const outlines = artwork.fills.map(({ x1, y1, x2, y2 }) =>
        rectangle(x1, y1, x2, y2)
    )
    const tracks = artwork.tracks.map((track) => ({
        distance: trackDistance(track),
        halfWidth: track.width / 2
    }))
    /**
     * Measures how deep a point lies inside of the printed area.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @returns {number} Negative outside.
     */
    const depth = (x, y) => {
        const signed = (ring) =>
            borderDistance(x, y, ring) * (isInside(x, y, ring) ? 1 : -1)
        const printed = Math.max(
            ...outlines.map((outline) => signed(outline) + FILL_SEAM_MIL),
            ...tracks.map(
                ({ distance, halfWidth }) => halfWidth - distance(x, y)
            ),
            ...artwork.arcs.map(
                (arc) =>
                    arc.width / 2 -
                    Math.abs(Math.hypot(x - arc.x, y - arc.y) - arc.radius)
            )
        )
        return Math.min(printed, ...cutouts.map((cutout) => -signed(cutout)))
    }
    const next = random(3)
    const samples = Array.from({ length: 4000 }, () => {
        const point = { x: next() * 440, y: next() * 440 }
        return { ...point, depth: depth(point.x, point.y) }
    })
        // Curves consist of short straight lines.
        .filter((sample) => Math.abs(sample.depth) > 0.25)
    const isPrinted = samples.map((sample) => sample.depth > 0)
    const printedCount = isPrinted.filter(Boolean).length
    assert.ok(printedCount > 600 && printedCount < 3000, String(printedCount))

    assert.deepEqual(
        findCovered(await buildArtwork(artwork), samples),
        isPrinted
    )
})

test('artwork of a large board with many drills is built quickly', async () => {
    const { outline, drills } = PolygonFixtures.drillGrid(60, 50)
    const next = random(8)
    const place = () => [next() * 6000, next() * 5000]
    const start = performance.now()
    const group = await buildArtwork({
        tracks: Array.from({ length: 3000 }, () => {
            const [x, y] = place()
            const [width, height] = [next() * 160 - 80, next() * 160 - 80]
            return { x1: x, y1: y, x2: x + width, y2: y + height, width: 6 }
        }),
        fills: [
            { points: outline },
            ...Array.from({ length: 1000 }, () => {
                const [x, y] = place()
                return { x1: x, y1: y, x2: x + 60, y2: y + 60 }
            })
        ],
        texts: Array.from({ length: 1000 }, () => {
            const [x, y] = place()
            return { value: 'R12', x, y, sizeX: 40, sizeY: 50, thickness: 6 }
        }),
        drillCutouts: drills
    })
    const elapsed = performance.now() - start
    const samples = drills.slice(0, 40).flatMap(({ [0]: { x, y } }) => [
        { x: x - 20.13, y: y + 0.07 },
        { x: x + 1.63, y: y + 0.07 }
    ])
    assert.deepEqual(
        findCovered(group, samples),
        samples.map((_sample, index) => index % 2 === 1)
    )
    // Comparing every hole with all others took more than 20 seconds.
    assert.ok(elapsed < 8000, 'took ' + Math.round(elapsed) + ' ms')
})

test('a cutout context finds the cutouts near a fill in their own order', () => {
    const { drills } = PolygonFixtures.drillGrid(8, 6)
    const cutouts = [...drills].reverse()
    const context = new PcbScene3dSilkscreenCutoutContext(cutouts)
    // The drills have a distance of 100 and a radius of 20.
    const near = (...sides) => context.cutoutsNear([rectangle(...sides)])
    assert.deepEqual(near(150, 150, 330, 250), [drills[10], drills[9]])
    assert.deepEqual(near(130, 130, 170, 170), [])
    assert.deepEqual(near(120, 95, 180, 105), [drills[1], drills[0]])
    assert.deepEqual(
        context.cutoutsNear([
            rectangle(90, 90, 95, 95),
            rectangle(190, 90, 195, 95)
        ]),
        [drills[1], drills[0]]
    )

    const none = []
    const empty = new PcbScene3dSilkscreenCutoutContext(none)
    assert.equal(empty.cutoutsNear([rectangle(0, 0, 9, 9)]), none)
})

test('ink beside pads with small round corners and bare tracks stays', async () => {
    const line = (y) => ({ x1: 0, y1: y, x2: 600, y2: y, width: 6 })
    // Wide pads and a long track, with lines near their long sides.
    const { top } = PcbScene3dSilkscreenCopperCutoutBuilder.apply(
        {
            top: {
                tracks: [45, 155, 245, 355, 470, 530].map(line)
            },
            bottom: {}
        },
        {
            pads: [
                { sizeTopX: 200, sizeTopY: 80, cornerRadiusTop: 5 },
                { sizeTopX: 80, sizeTopY: 80, cornerRadiusTop: 6 }
            ].map((pad, index) => ({
                ...pad,
                x: 300,
                y: 100 + index * 200,
                shapeTop: 2,
                hasRoundedRect: true
            })),
            tracks: [
                { ...line(500), layerId: 1, width: 12, solderMaskOpening: true }
            ]
        }
    )
    assert.equal(top.copperCutouts.length, 3)
    const samples = [45, 155, 245, 355, 470, 530, 100, 300, 500].flatMap((y) =>
        [181.3, 300.7, 417.9].map((x) => ({ x, y: y + 0.13 }))
    )
    assert.deepEqual(
        findCovered(await buildArtwork(top), samples),
        samples.map((_sample, index) => index < 18)
    )
})

test('drills in the bulge of an area stay free', async () => {
    const corners = [
        { x: 0, y: 0 },
        {
            x: 200,
            y: 0,
            isArc: true,
            centerX: 130,
            centerY: 70,
            radius: Math.hypot(70, 70),
            startAngle: -45,
            endAngle: 45
        },
        { x: 200, y: 140 },
        { x: 0, y: 140 }
    ]
    const samples = [
        { x: 100.3, y: 70.1 },
        { x: 205.3, y: 70.1 },
        { x: 217.3, y: 70.1 },
        { x: 233.3, y: 70.1 }
    ]
    for (const kind of ['drillCutouts', 'copperCutouts']) {
        const group = await buildArtwork({
            fills: [{ points: corners }],
            [kind]: [circle(217, 70, 7, 24)]
        })
        assert.deepEqual(
            findCovered(group, samples),
            [true, true, false, false],
            kind
        )
    }
})

test('pieces of the silkscreen overlap a little and those of copper do not', async () => {
    // The letter is a line of 30 mil around x = 50.
    const hole = rectangle(40, 80, 60, 120)
    const text = {
        value: 'I',
        x: 50,
        y: 0,
        sizeX: 40,
        sizeY: 200,
        thickness: 30,
        hAlign: 'center',
        vAlign: 'top'
    }
    const silkscreen = await buildArtwork({
        texts: [text],
        drillCutouts: [hole]
    })
    const copper = PcbScene3dCopperTextFactory.buildGroup(
        THREE,
        [text],
        10,
        samePoint,
        { drillCutouts: [hole], filterSide: false }
    )
    // Beside the hole, a bit behind its border, and in its middle.
    const samples = [39.95, 40.015, 40.2, 50.03].map((x) => ({ x, y: 97.07 }))
    assert.deepEqual(findCovered(silkscreen, samples), [
        true,
        true,
        false,
        false
    ])
    assert.deepEqual(findCovered(copper, samples), [true, false, false, false])
})
