import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dGeometryWorkerClient } from '../src/PcbScene3dGeometryWorkerClient.mjs'
import {
    FakeGroup,
    createDeferred,
    createRuntimeHarness,
    getLastCreatedRenderer,
    waitForCondition
} from './support/PcbScene3dRuntimeDeferredModelsHarness.mjs'

/** @returns {boolean} Whether the view has drawn a picture. */
function isPictureShown() {
    return getLastCreatedRenderer()?.renderCount > 0
}

test('runtime renders before generated geometry and waits for complete board and copper attachment', async (t) => {
    const board = createDeferred()
    const copper = createDeferred()
    const stages = []
    t.mock.method(
        PcbScene3dGeometryWorkerClient.prototype,
        'build',
        async (_THREE, kind) => {
            stages.push(kind)
            await (kind === 'board' ? board : copper).promise
            const group = new FakeGroup()
            group.add(new FakeGroup())
            return group
        }
    )
    const harness = createRuntimeHarness()
    let ready = false
    harness.runtime.whenReady().then(() => (ready = true))
    try {
        await waitForCondition(isPictureShown, 'first picture')
        assert.deepEqual(stages, ['board'])
        assert.equal(ready, false)
        board.resolve()
        await waitForCondition(
            () => stages.includes('copper'),
            'copper worker start'
        )
        assert.equal(ready, false)
        harness.runtime.setToggle('copper', false)
        copper.resolve()
        await harness.runtime.whenReady()
        assert.deepEqual(stages, ['board', 'copper'])
    } finally {
        board.resolve()
        copper.resolve()
        harness.restore()
    }
})

for (const pendingKind of ['board', 'copper']) {
    test(
        'runtime disposes detached ' +
            pendingKind +
            ' geometry returned after disposal',
        async (t) => {
            const release = createDeferred()
            let started = false
            let disposals = 0
            t.mock.method(
                PcbScene3dGeometryWorkerClient.prototype,
                'build',
                async (_THREE, kind) => {
                    if (kind === pendingKind) {
                        started = true
                        await release.promise
                    }
                    const group = new FakeGroup()
                    if (kind === pendingKind) {
                        const mesh = new FakeGroup()
                        mesh.geometry = {
                            dispose() {
                                disposals++
                            }
                        }
                        mesh.material = {
                            dispose() {
                                disposals++
                            }
                        }
                        group.add(mesh)
                    }
                    return group
                }
            )
            const harness = createRuntimeHarness()
            try {
                await waitForCondition(
                    () => started && isPictureShown(),
                    pendingKind + ' start'
                )
                harness.runtime.dispose()
                release.resolve()
                await waitForCondition(
                    () => disposals === 2,
                    'detached geometry disposal'
                )
            } finally {
                release.resolve()
                harness.restore()
            }
        }
    )
}

/**
 * Collects the meshes that a picture of a view shows.
 * @returns {object[]}
 */
function shownMeshes() {
    const meshes = []
    const pending = [getLastCreatedRenderer().lastScene]
    while (pending.length) {
        const object = pending.pop()
        if (object.geometry) meshes.push(object)
        pending.push(...(object.children || []))
    }
    return meshes
}

test('the first picture shows a plain board until the exact one is there', async (t) => {
    const board = createDeferred()
    const exact = new FakeGroup()
    exact.geometry = {}
    t.mock.method(
        PcbScene3dGeometryWorkerClient.prototype,
        'build',
        async (_THREE, kind) => {
            const group = new FakeGroup()
            if (kind === 'board') {
                await board.promise
                group.add(exact)
            }
            return group
        }
    )
    const harness = createRuntimeHarness()
    try {
        await waitForCondition(isPictureShown, 'first picture')
        const plain = shownMeshes()
        assert.ok(plain.length > 0)
        assert.ok(!plain.includes(exact))
        const disposed = plain.map(
            ({ geometry }) => (geometry.dispose = t.mock.fn())
        )

        board.resolve()
        await harness.runtime.whenReady()
        assert.deepEqual(shownMeshes(), [exact])
        assert.ok(disposed.every((dispose) => dispose.mock.callCount() > 0))
    } finally {
        board.resolve()
        harness.restore()
    }
})

test('the geometry is computed while the modules of a view still load', async (t) => {
    const client = mockGeometryClient(t, true)
    const modules = createDeferred()
    const harness = createRuntimeHarness({
        loadRuntimeModules: () => modules.promise
    })
    try {
        assert.deepEqual(client.stages, ['board', 'copper'])
        assert.equal(getLastCreatedRenderer(), null)
        modules.resolve()
        client.copper.resolve()
        await harness.runtime.whenReady()
        assert.deepEqual(client.stages, ['board', 'copper'])
    } finally {
        modules.resolve()
        client.copper.resolve()
        harness.restore()
    }
})

/**
 * Lets the geometry stages of all runtimes be built by hand.
 * @param {any} t Test context.
 * @param {boolean} isRunning Whether a worker builds them beside the runtime.
 * @returns {{ stages: string[], copper: ReturnType<typeof createDeferred>, reportCopper: (row: object) => void, copperTurn: Promise<void> | undefined }}
 */
function mockGeometryClient(t, isRunning) {
    const client = {
        stages: [],
        copper: createDeferred(),
        reportCopper: () => {},
        copperTurn: undefined
    }
    const { prototype } = PcbScene3dGeometryWorkerClient
    t.mock.getter(prototype, 'isRunning', () => isRunning)
    t.mock.method(
        prototype,
        'build',
        async (turn, kind, _scene, onProgress) => {
            client.stages.push(kind)
            if (kind === 'copper') {
                client.reportCopper = onProgress
                client.copperTurn = turn
                await client.copper.promise
            }
            const group = new FakeGroup()
            group.add(new FakeGroup())
            return group
        }
    )
    return client
}

/**
 * Creates a scene with a printed line, so that there is artwork to load.
 * @returns {object}
 */
function createPrintedScene() {
    const track = { x1: 0, y1: 0, x2: 50, y2: 0, width: 5 }
    return {
        board: {
            widthMil: 1200,
            heightMil: 800,
            centerX: 0,
            centerY: 0,
            thicknessMil: 62,
            segments: []
        },
        components: [],
        detail: {
            silkscreen: { top: { tracks: [track] } },
            tracks: [],
            arcs: [],
            pads: [],
            vias: []
        },
        externalPlacements: []
    }
}

test('a worker builds the copper while the artwork is still loading', async (t) => {
    const client = mockGeometryClient(t, true)
    const dispose = t.mock.method(
        PcbScene3dGeometryWorkerClient.prototype,
        'dispose',
        () => {}
    )
    const artwork = createDeferred()
    const rows = []
    const harness = createRuntimeHarness({
        sceneDescription: createPrintedScene(),
        loadSurface: () => artwork.promise.then(() => true),
        onProgress: (row) => rows.push(row)
    })
    try {
        await waitForCondition(
            () => rows.some(({ stage }) => stage === 'artwork'),
            'artwork start'
        )
        assert.deepEqual(client.stages, ['board', 'copper'])
        client.reportCopper({ stage: 'copper', completed: 1, total: 2 })
        const { overall, ...row } = rows.at(-1)
        assert.deepEqual(row, {
            stage: 'copper',
            completed: 1,
            total: 2,
            background: true
        })
        assert.ok(overall > rows.at(-2).overall, String(overall))
        artwork.resolve()
        await waitForCondition(
            () => rows.at(-1).stage === 'copper' && !rows.at(-1).background,
            'copper as the awaited stage'
        )
        client.reportCopper({ stage: 'copper', completed: 2, total: 2 })
        assert.equal(rows.at(-1).background, undefined)
        assert.equal(dispose.mock.callCount(), 0)
        client.copper.resolve()
        await harness.runtime.whenReady()
        // Nothing is left for the worker to do.
        assert.equal(dispose.mock.callCount(), 1)
        assert.deepEqual(client.stages, ['board', 'copper'])
    } finally {
        artwork.resolve()
        client.copper.resolve()
        harness.restore()
    }
})

for (const outcome of ['loads', 'fails']) {
    test(`copper of a worker joins the scene once the artwork ${outcome}`, async (t) => {
        const client = mockGeometryClient(t, true)
        const artwork = createDeferred()
        const harness = createRuntimeHarness({
            sceneDescription: createPrintedScene(),
            loadSurface: () =>
                artwork.promise.then(() => {
                    if (outcome === 'fails') throw new Error('No ink left.')
                    return true
                })
        })
        let isTurn = false
        try {
            await waitForCondition(
                () => client.stages.includes('copper'),
                'copper start'
            )
            client.copperTurn.then(() => (isTurn = true))
            await new Promise((resolve) => setTimeout(resolve, 20))
            assert.equal(isTurn, false)
            artwork.resolve()
            await waitForCondition(() => isTurn, 'turn of the copper')
        } finally {
            artwork.resolve()
            client.copper.resolve()
            harness.restore()
        }
    })
}

test('the copper waits for the artwork when no worker builds it', async (t) => {
    const client = mockGeometryClient(t, false)
    const artwork = createDeferred()
    const rows = []
    const harness = createRuntimeHarness({
        sceneDescription: createPrintedScene(),
        loadSurface: () => artwork.promise.then(() => true),
        onProgress: (row) => rows.push(row)
    })
    try {
        await waitForCondition(
            () => rows.some(({ stage }) => stage === 'artwork'),
            'artwork start'
        )
        assert.deepEqual(client.stages, ['board'])
        artwork.resolve()
        client.copper.resolve()
        await harness.runtime.whenReady()
        assert.deepEqual(client.stages, ['board', 'copper'])
    } finally {
        artwork.resolve()
        client.copper.resolve()
        harness.restore()
    }
})

test('copper that fails beside the artwork is reported once it is needed', async (t) => {
    const client = mockGeometryClient(t, true)
    client.copper.promise = Promise.reject(new Error('Out of copper.'))
    client.copper.promise.catch(() => {})
    const artwork = createDeferred()
    const rows = []
    const failures = []
    const harness = createRuntimeHarness({
        sceneDescription: createPrintedScene(),
        loadSurface: () => artwork.promise.then(() => true),
        onProgress: (row) => rows.push(row),
        onDiagnostics: (lines) =>
            failures.push(...lines.filter((line) => /copper\./.test(line)))
    })
    try {
        await waitForCondition(
            () => client.stages.includes('copper'),
            'copper start'
        )
        await new Promise((resolve) => setImmediate(resolve))
        assert.deepEqual(failures, [])
        artwork.resolve()
        await waitForCondition(
            () => rows.at(-1).stage === 'error',
            'reported failure'
        )
        assert.deepEqual(failures, [
            'Deferred 3D detail could not finish loading: Out of copper.'
        ])
    } finally {
        artwork.resolve()
        harness.restore()
    }
})
