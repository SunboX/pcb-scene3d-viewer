import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dController } from '../src/PcbScene3dController.mjs'
import { PcbScene3dGeneratedGeometryBuilder } from '../src/PcbScene3dGeneratedGeometryBuilder.mjs'
import { PcbScene3dGeometryTransfer } from '../src/PcbScene3dGeometryTransfer.mjs'
import { PcbScene3dGeometryWorkerClient } from '../src/PcbScene3dGeometryWorkerClient.mjs'
import { PcbScene3dPreloader } from '../src/PcbScene3dPreloader.mjs'

/** Browser worker that answers every stage with a generated board. */
class FakeGeometryWorker {
    /** @type {FakeGeometryWorker[]} */
    static started = []

    /** @type {Map<string, Set<(event: any) => void>>} */
    #listeners = new Map()

    /** @type {any[]} */
    messages = []

    /** @type {boolean} */
    isTerminated = false

    /**
     * @param {URL} url Address of the worker module.
     * @param {object} options Worker options.
     */
    constructor(url, options) {
        this.url = url
        this.options = options
        FakeGeometryWorker.started.push(this)
    }

    /**
     * @param {string} type Event type.
     * @param {(event: any) => void} listener Event listener.
     * @returns {void}
     */
    addEventListener(type, listener) {
        if (!this.#listeners.has(type)) this.#listeners.set(type, new Set())
        this.#listeners.get(type).add(listener)
    }

    /**
     * @param {any} message Request of the page.
     * @returns {void}
     */
    postMessage(message) {
        this.messages.push(message)
        if (message.type !== 'scene3d:geometry-build') return
        const { payload } = PcbScene3dGeometryTransfer.serialize(
            PcbScene3dGeneratedGeometryBuilder.build(
                THREE,
                message.kind,
                message.sceneDescription
            )
        )
        queueMicrotask(() =>
            this.emit('message', {
                data: {
                    type: 'scene3d:geometry-success',
                    requestId: message.requestId,
                    geometry: payload
                }
            })
        )
    }

    /**
     * @param {string} type Event type.
     * @param {any} event Event.
     * @returns {void}
     */
    emit(type, event) {
        for (const listener of this.#listeners.get(type) || []) listener(event)
    }

    /** @returns {void} */
    terminate() {
        this.isTerminated = true
    }
}

/**
 * Replaces globals for one test.
 * @param {import('node:test').TestContext} t Test context.
 * @param {Record<string, any>} values Globals of the test.
 * @returns {void}
 */
function setGlobals(t, values) {
    for (const [name, value] of Object.entries(values)) {
        const before = Object.getOwnPropertyDescriptor(globalThis, name)
        Object.defineProperty(globalThis, name, {
            configurable: true,
            writable: true,
            value
        })
        t.after(() => {
            if (before) Object.defineProperty(globalThis, name, before)
            else delete globalThis[name]
        })
    }
}

/**
 * Installs the fake worker and makes sure that no prepared one is left.
 * @param {import('node:test').TestContext} t Test context.
 * @returns {FakeGeometryWorker[]} Workers started in this test.
 */
function useFakeWorkers(t) {
    setGlobals(t, { Worker: FakeGeometryWorker })
    FakeGeometryWorker.started = []
    t.after(() => {
        for (const worker of FakeGeometryWorker.started)
            worker.emit('error', { message: 'closed' })
    })
    return FakeGeometryWorker.started
}

/** @returns {object} Made-up board with one drilled pad. */
function createScene() {
    return {
        board: {
            widthMil: 400,
            heightMil: 200,
            thicknessMil: 62,
            centerX: 0,
            centerY: 0,
            segments: []
        },
        detail: {
            pads: [
                {
                    x: 20,
                    y: 10,
                    holeDiameter: 20,
                    plated: true,
                    sizeTopX: 45,
                    sizeTopY: 45,
                    shapeTop: 1
                }
            ],
            vias: [],
            tracks: [],
            fills: [],
            arcs: [],
            polygons: [],
            silkscreen: { top: {}, bottom: {} }
        }
    }
}

test('a prepared worker loads its modules and builds the next view', async (t) => {
    const started = useFakeWorkers(t)

    PcbScene3dGeometryWorkerClient.prepare()
    PcbScene3dGeometryWorkerClient.prepare()

    assert.equal(started.length, 1)
    assert.equal(
        started[0].url.pathname.endsWith('/src/PcbScene3dGeometryWorker.mjs'),
        true
    )
    assert.deepEqual(started[0].messages, [
        {
            type: 'scene3d:geometry-prepare',
            threeModuleUrl: '/node_modules/three/build/three.module.js'
        }
    ])

    const first = new PcbScene3dGeometryWorkerClient()
    const second = new PcbScene3dGeometryWorkerClient()
    const board = await first.build(THREE, 'board', createScene())
    assert.equal(started.length, 1)
    assert.equal(first.isRunning, true)
    assert.ok(board.children.length > 0)

    // It belongs to that view alone, the next one gets its own worker.
    await second.build(THREE, 'board', createScene())
    assert.equal(started.length, 2)
    first.dispose()
    assert.equal(started[0].isTerminated, true)
    assert.equal(started[1].isTerminated, false)
    second.dispose()
})

test('a prepared worker that fails does not reach the next view', async (t) => {
    const started = useFakeWorkers(t)

    PcbScene3dGeometryWorkerClient.prepare()
    started[0].emit('error', { message: 'load failed' })
    assert.equal(started[0].isTerminated, true)

    const client = new PcbScene3dGeometryWorkerClient()
    const board = await client.build(THREE, 'board', createScene())
    assert.equal(started.length, 2)
    assert.ok(board.children.length > 0)
    client.dispose()
})

test('a prepared worker without its modules does not reach the next view', async (t) => {
    const started = useFakeWorkers(t)
    const missing = { data: { type: 'scene3d:geometry-unprepared' } }

    PcbScene3dGeometryWorkerClient.prepare()
    started[0].emit('message', missing)
    assert.equal(started[0].isTerminated, true)

    const client = new PcbScene3dGeometryWorkerClient()
    PcbScene3dGeometryWorkerClient.prepare()
    const board = await client.build(THREE, 'board', createScene())
    assert.equal(started.length, 2)
    assert.ok(board.children.length > 0)

    // The view asks a worker again that it got too early.
    started[1].emit('message', missing)
    assert.equal(started[1].isTerminated, false)
    assert.equal(client.isRunning, true)
    client.dispose()
})

test('a worker that is in use is not stopped by the preparation', async (t) => {
    const started = useFakeWorkers(t)

    PcbScene3dGeometryWorkerClient.prepare()
    const client = new PcbScene3dGeometryWorkerClient()
    await client.build(THREE, 'board', createScene())
    PcbScene3dGeometryWorkerClient.prepare()
    started[0].emit('error', { message: 'one stage failed' })

    // The view heard of the failure and builds the rest by itself.
    assert.equal(client.isRunning, false)
    assert.equal(started[1].isTerminated, false)
    assert.equal(started[1].messages.length, 1)
    client.dispose()
})

test('a stage that is computed ahead creates its materials in its turn', async (t) => {
    useFakeWorkers(t)
    const client = new PcbScene3dGeometryWorkerClient()
    let start = () => {}
    const turn = new Promise((resolve) => (start = resolve))
    let isBuilt = false
    const copper = client
        .build(
            turn.then(() => THREE),
            'copper',
            createScene()
        )
        .finally(() => (isBuilt = true))
    const [worker] = FakeGeometryWorker.started
    assert.deepEqual(
        worker.messages.map(({ kind }) => kind),
        ['copper']
    )
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(isBuilt, false)

    const artwork = new THREE.MeshBasicMaterial()
    start()
    const ids = []
    ;(await copper).traverse(({ material }) => {
        if (material) ids.push([material].flat().map(({ id }) => id))
    })
    assert.ok(ids.length > 0)
    assert.ok(ids.flat().every((id) => id > artwork.id))
    client.dispose()
})

test('views with an own worker leave the prepared one alone', async (t) => {
    const started = useFakeWorkers(t)
    PcbScene3dGeometryWorkerClient.prepare()

    const own = new FakeGeometryWorker('own', {})
    const client = new PcbScene3dGeometryWorkerClient({
        workerFactory: () => own
    })
    await client.build(THREE, 'board', createScene())

    assert.equal(own.messages.length, 1)
    assert.deepEqual(
        started[0].messages.map(({ type }) => type),
        ['scene3d:geometry-prepare']
    )
    client.dispose()
})

test('pages that forbid workers prepare nothing', (t) => {
    let attempts = 0
    setGlobals(t, {
        Worker: class {
            constructor() {
                attempts += 1
                throw new Error('blocked')
            }
        }
    })

    PcbScene3dGeometryWorkerClient.prepare()
    PcbScene3dGeometryWorkerClient.prepare()

    assert.equal(attempts, 2)
})

test('nothing is loaded ahead where no view can open', async (t) => {
    const started = useFakeWorkers(t)

    await PcbScene3dPreloader.preload()

    assert.equal(started.length, 0)
})

test('the modules of a view load while its scene is prepared', async (t) => {
    const started = useFakeWorkers(t)
    setGlobals(t, { window: { addEventListener() {} }, document: {} })
    const order = []
    let finish = null
    const options = {
        scenePrepClient: {
            prepareScene: () => {
                order.push('scene, workers: ' + started.length)
                return new Promise((resolve) => {
                    finish = resolve
                })
            }
        }
    }

    const controller = new PcbScene3dController({}, {}, options)
    assert.deepEqual(order, ['scene, workers: 1'])
    controller.dispose()
    finish(createScene())

    // A runtime of the host brings its own modules.
    new PcbScene3dController({}, {}, { ...options, createRuntime: () => ({}) })
    assert.deepEqual(order, ['scene, workers: 1', 'scene, workers: 1'])
})
