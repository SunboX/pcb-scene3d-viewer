import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dExternalModels } from '../src/PcbScene3dExternalModels.mjs'
import { PcbScene3dLoadProgress } from '../src/PcbScene3dLoadProgress.mjs'

const MEGABYTE = 1000000

/**
 * Creates placements of one model.
 * @param {string} name File name of the model.
 * @param {number} bytes Size of the file.
 * @param {number} [count] Number of placements.
 * @returns {object[]}
 */
function place(name, bytes, count = 1) {
    const file = new Blob([new Uint8Array(bytes)])
    return Array.from({ length: count }, (_, index) => ({
        designator: name + '-' + index,
        externalModel: {
            name: 'C:\\Models\\' + name,
            relativePath: 'models/' + name,
            format: 'step',
            file
        }
    }))
}

/**
 * Creates a printed board.
 * @param {object[]} externalPlacements Placements of component models.
 * @param {number} [records] Lines on the silkscreen and in the top copper.
 * @returns {object}
 */
function createScene(externalPlacements, records = 100) {
    const tracks = Array.from({ length: records }, () => ({ layerId: 1 }))
    return {
        externalPlacements,
        detail: { silkscreen: { top: { tracks } }, tracks }
    }
}

/**
 * Follows a scene until the view only waits for its models.
 * @param {object} scene Scene.
 * @param {object} [modelLoaderOptions] Model loading policy.
 * @returns {{ progress: PcbScene3dLoadProgress, last: () => number, shares: number[] }}
 */
function loadGeometry(scene, modelLoaderOptions) {
    const shares = []
    const progress = new PcbScene3dLoadProgress(
        ({ overall }) => shares.push(overall),
        scene,
        modelLoaderOptions
    )
    const total = scene.detail.silkscreen.top.tracks.length
    progress.start('board')
    progress.start('artwork')
    progress.observer('copper')({ stage: 'tracks', completed: total, total })
    progress.observer('artwork')({
        stage: 'silkscreen',
        completed: total,
        total
    })
    progress.start('copper')
    progress.countModels(0, scene.externalPlacements.length, { share: 0 })
    progress.waitForModels()
    return { progress, last: () => shares.at(-1), shares }
}

/**
 * Loads made-up models with a worker that reads each file in three steps.
 * @param {object[]} externalPlacements Placements.
 * @returns {Promise<{ completed: number, total: number, share: number, model?: string }[]>} Reports.
 */
async function loadModels(externalPlacements) {
    const { Worker } = globalThis
    globalThis.Worker = class {
        #listener

        /** @param {string} type @param {Function} listener @returns {void} */
        addEventListener(type, listener) {
            if (type === 'message') this.#listener = listener
        }

        /** @returns {void} */
        postMessage() {
            for (const progress of [0.25, 0.75]) {
                this.#listener({ data: { stage: 'mesh', progress } })
            }
            const position = { array: [0, 0, 0, 1, 0, 0, 0, 1, 0] }
            const meshes = [
                { attributes: { position }, index: { array: [0, 1, 2] } }
            ]
            this.#listener({ data: { result: { success: true, meshes } } })
        }
    }
    const reports = []
    try {
        const diagnostics = await PcbScene3dExternalModels.loadIntoScene({
            three: THREE,
            externalModelsGroup: new THREE.Group(),
            sceneDescription: { externalPlacements },
            onProgress: (completed, total, details) =>
                reports.push({ completed, total, ...details })
        })
        assert.deepEqual(diagnostics, [])
    } finally {
        globalThis.Worker = Worker
    }
    return reports
}

test('a large model counts more than thousands of lines on the board', () => {
    const scene = createScene(
        [
            ...place('pin.step', 20000, 60),
            ...place('module.step', 5 * MEGABYTE)
        ],
        5000
    )
    const { progress, last, shares } = loadGeometry(scene)
    assert.ok(last() > 0.1 && last() < 0.5, String(last()))
    progress.countModels(60, 61, { share: 0.1 })
    assert.ok(last() < 0.6, String(last()))
    progress.countModels(60, 61, { share: 0.55, model: 'module.step' })
    assert.ok(last() > 0.6 && last() < 0.85, String(last()))
    progress.countModels(61, 61, { share: 1 })
    progress.start('complete')
    assert.equal(last(), 1)
    assert.deepEqual(
        shares,
        shares.toSorted((left, right) => left - right)
    )
})

test('a board without models takes the whole progress', () => {
    const { progress, last } = loadGeometry(createScene([]))
    assert.ok(last() > 0.99, String(last()))
    progress.start('complete')
    assert.equal(last(), 1)
})

test('only models that can be loaded take time', () => {
    // A board without its models only names them.
    const scene = createScene(
        Array.from({ length: 30 }, (_, index) => ({
            externalModel: {
                name: index + '.step',
                format: 'step',
                sourceUrl: '${MODELS}/' + index + '.step'
            }
        }))
    )
    const local = loadGeometry(scene).last()
    assert.ok(local > 0.85, String(local))
    const online = loadGeometry(scene, { fetch() {} }).last()
    assert.ok(online < 0.2, String(online))
})

test('the view does not wait for copper of inner layers', () => {
    const scene = createScene([])
    const inner = Array.from({ length: 50000 }, () => ({ layerId: 2 }))
    scene.detail.tracks = [...scene.detail.tracks, ...inner]
    const { shares } = loadGeometry(scene)
    // The board and the copper are ready, and the silkscreen is not.
    assert.ok(shares[2] > 0.6, shares.join(' '))
})

test('holes take time, and pads take none beside the lines of the copper', () => {
    // Share that is over once the board with its holes is there.
    const afterBoard = (pads) => {
        const scene = createScene([], 5000)
        scene.detail.pads = pads
        return loadGeometry(scene).shares[1]
    }
    const pads = (holeDiameter) =>
        Array.from({ length: 10000 }, () => ({ sizeTopX: 60, holeDiameter }))
    const withoutPads = afterBoard([])
    assert.equal(afterBoard(pads(0)), withoutPads)
    assert.ok(afterBoard(pads(30)) > withoutPads + 0.4)

    // Pads that are ready do not stand for lines that are not.
    const shares = []
    const scene = createScene([], 5000)
    scene.detail.pads = pads(0)
    const progress = new PcbScene3dLoadProgress(
        ({ overall }) => shares.push(overall),
        scene
    )
    progress.start('copper')
    const report = progress.observer('copper')
    report({ stage: 'pads', completed: 20000, total: 20000 })
    assert.equal(shares[1], shares[0])
    report({ stage: 'tracks', completed: 2500, total: 5000 })
    assert.ok(shares[2] > shares[1])
})

test('batches without records leave the progress a number', () => {
    const { progress, last } = loadGeometry(createScene([], 0))
    assert.ok(last() > 0.99, String(last()))
    progress.countModels(0, 0)
    assert.ok(last() > 0.99, String(last()))
    progress.start('complete')
    assert.equal(last(), 1)
})

test('batches of the same name count for their own part', () => {
    const shares = []
    const progress = new PcbScene3dLoadProgress(
        ({ overall }) => shares.push(overall),
        createScene([], 100)
    )
    progress.start('board')
    progress.start('artwork')
    const all = { stage: 'tracks', completed: 100, total: 100 }
    progress.observer('artwork')(all)
    const before = shares.at(-1)
    progress.observer('copper')(all)
    assert.ok(shares.at(-1) > before, shares.join(' '))
})

test('a board that is a single model waits for it', () => {
    const [{ externalModel }] = place('assembly.step', 10 * MEGABYTE)
    const { last } = loadGeometry({
        ...createScene(place('unused.step', 100)),
        boardAssemblyModel: externalModel
    })
    assert.ok(last() < 0.25, String(last()))
})

test('late batches of a finished part do not lower the progress', () => {
    const { progress, last } = loadGeometry(createScene(place('a.step', 100)))
    const before = last()
    progress.observer('copper')({ stage: 'fills', completed: 0, total: 9 })
    progress.observer('copper')({ stage: 'fills', completed: 9, total: 9 })
    progress.countModels(0, 1, { share: 0 })
    assert.equal(last(), before)
})

test('models count with their size while they are being read', async () => {
    const reports = await loadModels([
        ...place('module.step', 4 * MEGABYTE),
        ...place('pin.step', 10000, 3)
    ])
    assert.deepEqual(
        reports.map(({ completed, total, model }) => [completed, total, model]),
        [
            [0, 4, undefined],
            [0, 4, 'pin.step'],
            [0, 4, 'pin.step'],
            [1, 4, undefined],
            [2, 4, undefined],
            [3, 4, undefined],
            [3, 4, 'module.step'],
            [3, 4, 'module.step'],
            [4, 4, undefined]
        ]
    )
    const shares = reports.map(({ share }) => share)
    assert.equal(shares[0], 0)
    // The three small ones are over soon, and the large one fills the rest.
    assert.ok(shares[5] < 0.05, String(shares[5]))
    assert.ok(Math.abs(shares[6] - 0.27) < 0.03, String(shares[6]))
    assert.ok(Math.abs(shares[7] - 0.76) < 0.03, String(shares[7]))
    assert.ok(Math.abs(shares[8] - 1) < 1e-9, String(shares[8]))
})
