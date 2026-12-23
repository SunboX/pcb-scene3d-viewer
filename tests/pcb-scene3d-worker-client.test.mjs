import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dWorkerClient } from '../src/PcbScene3dWorkerClient.mjs'

/**
 * Minimal worker fake for the 3D worker client tests.
 */
class FakeWorker {
    /** @type {Map<string, Set<(event: any) => void>>} */
    #listeners

    /** @type {any[]} */
    postedMessages

    /** @type {boolean} */
    terminated

    constructor() {
        this.#listeners = new Map()
        this.postedMessages = []
        this.terminated = false
    }

    /**
     * @param {string} type
     * @param {(event: any) => void} listener
     * @returns {void}
     */
    addEventListener(type, listener) {
        if (!this.#listeners.has(type)) {
            this.#listeners.set(type, new Set())
        }

        this.#listeners.get(type)?.add(listener)
    }

    /**
     * @param {string} type
     * @param {(event: any) => void} listener
     * @returns {void}
     */
    removeEventListener(type, listener) {
        this.#listeners.get(type)?.delete(listener)
    }

    /**
     * @param {any} message
     * @returns {void}
     */
    postMessage(message) {
        this.postedMessages.push(message)
    }

    /**
     * @returns {void}
     */
    terminate() {
        this.terminated = true
    }

    /**
     * @param {any} data
     * @returns {void}
     */
    emitMessage(data) {
        ;[...(this.#listeners.get('message') || [])].forEach((listener) =>
            listener({ data })
        )
    }

    /**
     * @param {string} message
     * @returns {void}
     */
    emitError(message) {
        ;[...(this.#listeners.get('error') || [])].forEach((listener) =>
            listener({ message })
        )
    }
}

/**
 * Verifies the worker client posts a prep job and resolves the response.
 */
test('PcbScene3dWorkerClient resolves scene prep responses', async () => {
    const worker = new FakeWorker()
    const client = new PcbScene3dWorkerClient(() => worker)
    const pendingPrepare = client.prepareScene(
        { pcb: { boardOutline: {}, components: [] } },
        [
            {
                name: 'body.step',
                relativePath: 'Models/body.step',
                format: 'step'
            }
        ]
    )

    assert.equal(worker.postedMessages.length, 1)
    assert.equal(worker.postedMessages[0].type, 'scene3d:prepare')

    worker.emitMessage({
        type: 'scene3d:success',
        requestId: worker.postedMessages[0].requestId,
        sceneDescription: {
            board: {},
            components: [],
            externalPlacements: [],
            detail: {}
        }
    })

    await assert.doesNotReject(pendingPrepare)
})

/**
 * Verifies the worker client terminates its worker on dispose.
 */
test('PcbScene3dWorkerClient terminates the worker on dispose', () => {
    const worker = new FakeWorker()
    const client = new PcbScene3dWorkerClient(() => worker)

    client.dispose()

    assert.equal(worker.terminated, true)
})

/** Verifies failed cloning rejects only that request and allows a later retry. */
test('PcbScene3dWorkerClient recovers after a synchronous post failure', async () => {
    const worker = new FakeWorker()
    const postMessage = worker.postMessage.bind(worker)
    worker.postMessage = (message) => postMessage(structuredClone(message))
    const client = new PcbScene3dWorkerClient(() => worker)

    await assert.rejects(client.prepareScene({}, new Proxy([], {})), {
        name: 'DataCloneError'
    })
    const next = client.prepareScene({}, [])
    worker.emitMessage({
        type: 'scene3d:success',
        requestId: worker.postedMessages[0].requestId,
        sceneDescription: { components: [] }
    })
    assert.deepEqual(await next, { components: [] })
    client.dispose()
})

test('PcbScene3dWorkerClient replaces a worker that failed before its first scene', async () => {
    const workers = []
    const client = new PcbScene3dWorkerClient(() => {
        workers.push(new FakeWorker())
        return workers.at(-1)
    })

    // The scripts did not arrive, so this worker would never answer.
    workers[0].emitError('load failed')
    assert.equal(workers[0].terminated, true)

    const scene = client.prepareScene({}, [])
    assert.equal(workers.length, 2)
    workers[1].emitMessage({
        type: 'scene3d:success',
        requestId: workers[1].postedMessages[0].requestId,
        sceneDescription: { components: [] }
    })
    assert.deepEqual(await scene, { components: [] })

    client.dispose()
    await assert.rejects(client.prepareScene({}, []), /unavailable/)
    assert.equal(workers.length, 2)
})

test('PcbScene3dWorkerClient tells waiting scenes that their worker failed', async () => {
    const workers = []
    const client = new PcbScene3dWorkerClient(() => {
        workers.push(new FakeWorker())
        return workers.at(-1)
    })
    const scene = client.prepareScene({}, [])

    workers[0].emitError('load failed')

    await assert.rejects(scene, /3D scene worker failed: load failed/)
    client.dispose()
})

test('PcbScene3dWorkerClient ends its worker as soon as nobody waits for a scene', async () => {
    const workers = []
    const client = new PcbScene3dWorkerClient(() => {
        workers.push(new FakeWorker())
        return workers.at(-1)
    })
    const answer = (worker, index, type) =>
        worker.emitMessage({
            type,
            requestId: worker.postedMessages[index].requestId,
            sceneDescription: { index },
            message: 'no scene'
        })

    // Its copy of the document would take memory while the view is built.
    const first = client.prepareScene({}, [])
    const second = client.prepareScene({}, [])
    answer(workers[0], 0, 'scene3d:progress')
    answer(workers[0], 0, 'scene3d:success')
    assert.deepEqual(await first, { index: 0 })
    assert.equal(workers[0].terminated, false)
    answer(workers[0], 1, 'scene3d:error')
    await assert.rejects(second, /no scene/)
    assert.equal(workers[0].terminated, true)
    assert.equal(workers.length, 1)

    const third = client.prepareScene({}, [])
    assert.equal(workers.length, 2)
    answer(workers[1], 0, 'scene3d:success')
    assert.deepEqual(await third, { index: 0 })
    assert.equal(workers[1].terminated, true)
    client.dispose()
})
