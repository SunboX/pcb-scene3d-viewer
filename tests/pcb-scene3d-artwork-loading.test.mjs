import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dFrameBudget } from '../src/PcbScene3dFrameBudget.mjs'
import { PcbScene3dLoadProgress } from '../src/PcbScene3dLoadProgress.mjs'
import { PcbScene3dRuntimeSurfaceArtworkLoader } from '../src/PcbScene3dRuntimeSurfaceArtworkLoader.mjs'
import { PcbScene3dTrueTypeTextFactory } from '../src/PcbScene3dTrueTypeTextFactory.mjs'
import { MeshFixtures } from './helpers/MeshFixtures.mjs'

const TRACK = { x1: 0, y1: 0, x2: 50, y2: 0, width: 5 }

/**
 * Creates a clock that is set by hand and counts the frames it was asked for.
 * @returns {{ time: number, frames: number, performance: object, requestAnimationFrame: (callback: () => void) => void }}
 */
function createClock() {
    const clock = {
        time: 0,
        frames: 0,
        performance: { now: () => clock.time },
        requestAnimationFrame(callback) {
            clock.frames += 1
            clock.time += 16
            callback()
        }
    }
    return clock
}

/**
 * Loads the artwork of a made-up board into empty groups.
 * @param {object} detail Artwork of the board.
 * @param {object} [options] More options of the loader.
 * @returns {Promise<{ didLoad: boolean, groups: Map<string, any>, rows: object[] }>}
 */
async function loadArtwork(detail, options = {}) {
    const rows = []
    const groups = new Map(
        ['silkscreen', 'paste'].map((name) => [name, new THREE.Group()])
    )
    const didLoad = await PcbScene3dRuntimeSurfaceArtworkLoader.loadAll({
        three: THREE,
        groups,
        sceneDescription: { board: { thicknessMil: 60 }, detail },
        normalizePoint: (x, y) => ({ x, y }),
        shouldContinue: () => true,
        onProgress: (row) => rows.push(row),
        ...options
    })
    return { didLoad, groups, rows }
}

/**
 * Measures the lowest and the highest point of a group.
 * @param {any} group Group.
 * @returns {number[]}
 */
function heights(group) {
    const box = new THREE.Box3().setFromObject(group)
    return [box.min.z, box.max.z].map((value) => Number(value.toFixed(2)))
}

test('long work only waits for a frame after its share of the last one', async () => {
    const clock = createClock()
    const budget = new PcbScene3dFrameBudget(clock)
    const pauseAfter = async (milliseconds) => {
        clock.time += milliseconds
        await budget.pause()
        return clock.frames
    }
    assert.equal(await pauseAfter(0), 0)
    assert.equal(await pauseAfter(6), 0)
    assert.equal(await pauseAfter(3), 0)
    assert.equal(await pauseAfter(1), 1)
    // The next share starts with the new frame.
    assert.equal(await pauseAfter(9), 1)
    assert.equal(await pauseAfter(40), 2)
})

test('rows of stages that nobody waits for are marked', () => {
    const rows = []
    const progress = new PcbScene3dLoadProgress(({ overall, ...row }) =>
        rows.push(row)
    )
    progress.start('artwork')
    progress.observer('copper')({ stage: 'copper', completed: 1, total: 4 })
    progress.observer('artwork')({ stage: 'paste', completed: 2, total: 3 })
    progress.countModels(1, 5)
    progress.start('copper')
    progress.observer('copper')({ stage: 'copper', completed: 4, total: 4 })
    progress.waitForModels()
    progress.countModels(1, 5, { share: 0.4, model: 'relay.step' })
    progress.countModels(2, 5)
    assert.deepEqual(rows, [
        { stage: 'artwork' },
        { stage: 'copper', completed: 1, total: 4, background: true },
        { stage: 'paste', completed: 2, total: 3 },
        { stage: 'models', completed: 1, total: 5, background: true },
        { stage: 'copper' },
        { stage: 'copper', completed: 4, total: 4 },
        { stage: 'models', completed: 1, total: 5 },
        { stage: 'models', completed: 1, total: 5, model: 'relay.step' },
        { stage: 'models', completed: 2, total: 5 }
    ])
})

test('nothing is counted when nobody looks at the progress', () => {
    const progress = new PcbScene3dLoadProgress(undefined)
    assert.equal(progress.observer('copper'), undefined)
    progress.start('board')
    progress.countModels(1, 2)
    progress.waitForModels()
})

test('silkscreen and solder paste lie on both faces of the board', async () => {
    const sides = { top: { tracks: [TRACK] }, bottom: { tracks: [TRACK] } }
    const { didLoad, groups, rows } = await loadArtwork({
        silkscreen: sides,
        paste: sides
    })
    assert.equal(didLoad, true)
    const [silkscreen, paste] = [...groups.values()].map(heights)
    for (const [low, high] of [silkscreen, paste]) {
        assert.ok(high > 30 && high < 32, String(high))
        assert.equal(low, -high)
    }
    assert.ok(paste[1] > silkscreen[1])
    assert.deepEqual(rows, [
        { stage: 'silkscreen', completed: 0, total: 2 },
        { stage: 'silkscreen', completed: 2, total: 2 },
        { stage: 'paste', completed: 0, total: 2 },
        { stage: 'paste', completed: 2, total: 2 }
    ])
})

test('artwork of many batches becomes a single mesh', async () => {
    const tracks = Array.from({ length: 700 }, (_, index) => ({
        ...TRACK,
        y1: index * 10,
        y2: index * 10
    }))
    const { groups, rows } = await loadArtwork({
        silkscreen: { top: { tracks } }
    })
    assert.equal(MeshFixtures.meshes(groups.get('silkscreen')).length, 1)
    assert.ok(rows.length > 10)
    assert.deepEqual(rows.at(-1), {
        stage: 'silkscreen',
        completed: 700,
        total: 700
    })
})

test('fonts are prepared for the silkscreen only', async (t) => {
    const prepare = t.mock.method(
        PcbScene3dTrueTypeTextFactory,
        'prepareEmbeddedFonts',
        async () => {}
    )
    const embeddedFonts = [{ name: 'Example' }]
    const paste = { top: { tracks: [TRACK] } }
    await loadArtwork({ paste, embeddedFonts })
    assert.equal(prepare.mock.callCount(), 0)
    await loadArtwork({ silkscreen: paste, paste, embeddedFonts })
    assert.equal(prepare.mock.callCount(), 1)
    assert.equal(prepare.mock.calls[0].arguments[0], embeddedFonts)
})

test('boards without artwork and closed views stay empty', async () => {
    const empty = await loadArtwork({})
    assert.equal(empty.didLoad, false)
    const closed = await loadArtwork(
        { silkscreen: { top: { tracks: [TRACK] } } },
        { shouldContinue: () => false }
    )
    assert.equal(closed.didLoad, false)
    for (const { groups } of [empty, closed]) {
        for (const group of groups.values()) {
            assert.equal(group.children.length, 0)
        }
    }
})
