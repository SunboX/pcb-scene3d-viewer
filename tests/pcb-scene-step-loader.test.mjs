import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dStepImporterLoader } from '../src/PcbScene3dStepImporterLoader.mjs'
import { PcbScene3dStepLoader } from '../src/PcbScene3dStepLoader.mjs'

/**
 * Minimal worker fake for STEP loader lifecycle tests.
 */
class FakeStepWorker {
    /** @type {Map<string, Set<(event: any) => void>>} */
    #listeners

    /** @type {any[]} */
    postedMessages

    /** @type {number} */
    terminateCalls

    /** @type {number} */
    #failPost

    /** @type {boolean} */
    #failNextMessage

    /** @type {number[]} */
    #progress

    /**
     * @param {{ failPost?: number, failNextMessage?: boolean, progress?: number[] }} [options]
     */
    constructor(options = {}) {
        this.#listeners = new Map()
        this.postedMessages = []
        this.terminateCalls = 0
        this.#failPost = options.failPost || 0
        this.#failNextMessage = options.failNextMessage === true
        this.#progress = options.progress || []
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
     * @param {{ buffer?: Uint8Array }} message
     * @param {Transferable[]} [transfer]
     * @returns {void}
     */
    postMessage(message, transfer = []) {
        const workerMessage = structuredClone(message, { transfer })
        this.postedMessages.push(workerMessage)
        queueMicrotask(() => {
            if (workerMessage.reportProgress) {
                this.#progress.forEach((progress) =>
                    this.#emit({ id: undefined, stage: 'mesh', progress })
                )
            }

            if (this.postedMessages.length === this.#failPost) {
                this.#emitError('Synthetic STEP worker failure.')
                return
            }

            if (this.#failNextMessage) {
                this.#failNextMessage = false
                this.#emitResult({
                    success: false,
                    error: 'Importer resource could not be fetched.'
                })
                return
            }

            const byteLength = Number(workerMessage?.buffer?.byteLength || 0)
            this.#emitResult({
                success: true,
                meshes: [
                    {
                        name: 'body-' + this.postedMessages.length,
                        color: [0.4, 0.5, 0.6],
                        attributes: {
                            position: {
                                array: [0, 0, 0, byteLength || 1, 0, 0, 0, 1, 0]
                            },
                            normal: {
                                array: [0, 0, 1, 0, 0, 1, 0, 0, 1]
                            }
                        },
                        index: { array: [0, 1, 2] }
                    }
                ]
            })
        })
    }

    /**
     * @returns {void}
     */
    terminate() {
        this.terminateCalls += 1
    }

    /**
     * @param {any} result
     * @returns {void}
     */
    #emitResult(result) {
        this.#emit({ id: undefined, result })
    }

    /**
     * @param {object} data
     * @returns {void}
     */
    #emit(data) {
        ;[...(this.#listeners.get('message') || [])].forEach((listener) =>
            listener({ data })
        )
    }

    /**
     * @param {string} message
     * @returns {void}
     */
    #emitError(message) {
        ;[...(this.#listeners.get('error') || [])].forEach((listener) =>
            listener({ message })
        )
    }
}

test('PcbScene3dStepImporterLoader returns the reader functions of the module', async () => {
    const loadedUrls = []
    const importer = { ReadStepFile() {} }
    const result = await PcbScene3dStepImporterLoader.load({
        moduleUrl: '/node_modules/trislate/src/index.mjs?v=12',
        loadModule: async (url) => {
            loadedUrls.push(url)
            return importer
        }
    })

    assert.equal(result, importer)
    assert.deepEqual(loadedUrls, ['/node_modules/trislate/src/index.mjs?v=12'])
})

test('PcbScene3dStepImporterLoader rejects missing URLs and modules without a reader', async () => {
    await assert.rejects(
        PcbScene3dStepImporterLoader.load({
            moduleUrl: '/other.mjs',
            loadModule: async () => ({})
        }),
        /exports no ReadStepFile/u
    )
    await assert.rejects(PcbScene3dStepImporterLoader.load({}), TypeError)
    await assert.rejects(PcbScene3dStepImporterLoader.loadCached({}), TypeError)
})

test('PcbScene3dStepImporterLoader retries a rejected cached import', async () => {
    let loadCalls = 0
    const options = {
        moduleUrl: '/retryable/index.mjs',
        loadModule: async () => {
            loadCalls += 1
            if (loadCalls === 1) {
                throw new Error('Transient module failure.')
            }
            return { ReadStepFile() {} }
        }
    }

    await assert.rejects(
        PcbScene3dStepImporterLoader.loadCached(options),
        /Transient module failure/u
    )
    const importer = await PcbScene3dStepImporterLoader.loadCached(options)
    const cachedImporter =
        await PcbScene3dStepImporterLoader.loadCached(options)

    assert.equal(typeof importer.ReadStepFile, 'function')
    assert.equal(cachedImporter, importer)
    assert.equal(loadCalls, 2)
})

/**
 * Verifies repeated STEP loads reuse the cached importer result.
 */
test('PcbScene3dStepLoader caches parsed STEP payloads by model identity', async () => {
    let importerCalls = 0
    const loader = new PcbScene3dStepLoader({
        importerLoader: async () => ({
            ReadStepFile(content, params) {
                importerCalls += 1

                assert.equal(content instanceof Uint8Array, true)
                assert.equal(params.linearUnit, 'inch')

                return {
                    success: true,
                    meshes: [
                        {
                            name: 'body',
                            color: [0.5, 0.5, 0.5],
                            brep_faces: [
                                {
                                    first: 1,
                                    last: 1,
                                    color: [0.9, 0.8, 0.7]
                                }
                            ],
                            attributes: {
                                position: {
                                    array: [0, 0, 0, 1, 0, 0, 0, 1, 0]
                                },
                                normal: { array: [0, 0, 1, 0, 0, 1, 0, 0, 1] }
                            },
                            index: { array: [0, 1, 2] }
                        }
                    ]
                }
            }
        })
    })
    const model = {
        origin: 'embedded',
        name: 'SOT-23_Y.stp',
        format: 'step',
        payloadText: 'ISO-10303-21;',
        sourceStream: 'Models/0'
    }

    const firstLoad = await loader.loadModel(model)
    const secondLoad = await loader.loadModel(model)

    assert.equal(importerCalls, 1)
    assert.equal(firstLoad, secondLoad)
    assert.equal(firstLoad.meshPayloads.length, 1)
    assert.deepEqual(
        firstLoad.meshPayloads[0].positions,
        new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
    )
    assert.deepEqual(
        firstLoad.meshPayloads[0].indices,
        new Uint32Array([0, 1, 2])
    )
    assert.deepEqual(firstLoad.meshPayloads[0].faceColors, [
        {
            first: 1,
            last: 1,
            color: [0.9, 0.8, 0.7]
        }
    ])
})

test('PcbScene3dStepLoader distinguishes canonical paths and reuses identical sources', async () => {
    let importerCalls = 0
    const loader = new PcbScene3dStepLoader({
        importerLoader: async () => ({
            ReadStepFile() {
                importerCalls += 1
                return {
                    success: true,
                    meshes: [
                        {
                            name: 'body',
                            color: [0.5, 0.5, 0.5],
                            attributes: {
                                position: {
                                    array: [0, 0, 0, 1, 0, 0, 0, 1, 0]
                                },
                                normal: { array: [] }
                            },
                            index: { array: [0, 1, 2] }
                        }
                    ]
                }
            }
        })
    })
    const first = {
        id: 'asset-a',
        name: 'body.step',
        format: 'step',
        data: new Uint8Array([1]),
        source: { projectRelativePath: 'models/a/body.step' }
    }
    const sameSource = {
        id: 'asset-a-copy',
        name: 'body.step',
        format: 'step',
        data: new Uint8Array([1]),
        source: { projectRelativePath: 'models/a/body.step' }
    }
    const collision = {
        id: 'asset-b',
        name: 'body.step',
        format: 'step',
        data: new Uint8Array([2]),
        source: { projectRelativePath: 'models/b/body.step' }
    }
    const textSource = {
        id: 'asset-c',
        name: 'body.step',
        format: 'step',
        text: 'ISO-10303-21;',
        source: { projectRelativePath: 'models/c/body.step' }
    }

    const firstResult = await loader.loadModel(first)
    const repeatedResult = await loader.loadModel(sameSource)
    const collisionResult = await loader.loadModel(collision)
    const textResult = await loader.loadModel(textSource)

    assert.equal(firstResult, repeatedResult)
    assert.notEqual(firstResult, collisionResult)
    assert.notEqual(collisionResult, textResult)
    assert.equal(importerCalls, 3)
})

/**
 * Verifies that buffers a graphics card can use survive normalization, so
 * large STEP models are not copied before rendering.
 */
test('PcbScene3dStepLoader preserves drawable mesh arrays', async () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
    const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1])
    const indices = new Uint32Array([0, 1, 2])
    const loader = new PcbScene3dStepLoader({
        importerLoader: async () => ({
            ReadStepFile() {
                return {
                    success: true,
                    meshes: [
                        {
                            name: 'typed-body',
                            color: [0.5, 0.5, 0.5],
                            brep_faces: [
                                {
                                    first: 0,
                                    last: 0,
                                    color: [0.9, 0.8, 0.7]
                                }
                            ],
                            attributes: {
                                position: { array: positions },
                                normal: { array: normals }
                            },
                            index: { array: indices }
                        }
                    ]
                }
            }
        })
    })

    const load = await loader.loadModel({
        origin: 'session',
        name: 'typed.step',
        format: 'step',
        payloadText: 'ISO-10303-21;',
        relativePath: 'parts/typed.step'
    })

    assert.equal(load.meshPayloads[0].positions, positions)
    assert.equal(load.meshPayloads[0].normals, normals)
    assert.equal(load.meshPayloads[0].indices, indices)
    assert.deepEqual(load.meshPayloads[0].faceColors, [
        {
            first: 0,
            last: 0,
            color: [0.9, 0.8, 0.7]
        }
    ])
})

/**
 * Verifies that one draw call shows all neighboring faces of one color.
 */
test('PcbScene3dStepLoader joins neighboring faces of one color', async () => {
    const [red, blue] = [
        [1, 0, 0],
        [0, 0, 1]
    ]
    const colors = [red, [...red], blue, null, null, red]
    const faces = colors.map((color, index) => ({
        first: 2 * index,
        last: 2 * index + 1,
        color
    }))
    // An empty face has no triangles, and the next face starts at its place.
    faces.splice(1, 0, { first: 2, last: 1, color: blue })
    const loader = new PcbScene3dStepLoader({
        importerLoader: async () => ({
            ReadStepFile: async () => ({
                success: true,
                meshes: [
                    {
                        name: 'faces',
                        brep_faces: faces,
                        attributes: {
                            position: {
                                array: new Float64Array([
                                    0, 0, 0, 1, 0, 0, 0, 1, 0.1
                                ])
                            },
                            normal: {
                                array: new Float64Array([
                                    0, 0, 1, 0, 0, 1, 0, 0, 1
                                ])
                            }
                        },
                        index: {
                            array: Uint32Array.from(
                                { length: 6 * colors.length },
                                (_, index) => index % 3
                            )
                        }
                    }
                ]
            })
        })
    })

    const { meshPayloads } = await loader.loadModel({
        origin: 'session',
        name: 'faces.step',
        payloadText: 'ISO-10303-21;',
        relativePath: 'parts/faces.step'
    })

    assert.deepEqual(meshPayloads[0].faceColors, [
        { first: 0, last: 3, color: red },
        { first: 4, last: 5, color: blue },
        { first: 6, last: 9, color: null },
        { first: 10, last: 11, color: red }
    ])
    assert.deepEqual(
        meshPayloads[0].positions,
        new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0.1])
    )
    assert.ok(meshPayloads[0].normals instanceof Float32Array)
    assert.deepEqual(faces[0], { first: 0, last: 1, color: red })
})

/**
 * Verifies importer failures reject cleanly with a descriptive STEP error.
 */
test('PcbScene3dStepLoader rejects invalid STEP payloads cleanly', async () => {
    const loader = new PcbScene3dStepLoader({
        importerLoader: async () => ({
            ReadStepFile() {
                return {
                    success: false
                }
            }
        })
    })

    await assert.rejects(
        loader.loadModel({
            origin: 'embedded',
            name: 'broken.stp',
            format: 'step',
            payloadText: 'not a real step file',
            sourceStream: 'Models/9'
        }),
        /STEP import failed for broken\.stp/
    )
})

/**
 * Verifies STEP payloads with obviously baked-in XY world offsets are
 * normalized back around the local origin.
 */
test('PcbScene3dStepLoader normalizes large baked-in XY model offsets', async () => {
    const loader = new PcbScene3dStepLoader({
        importerLoader: async () => ({
            ReadStepFile() {
                return {
                    success: true,
                    meshes: [
                        {
                            name: 'body',
                            color: [0.5, 0.5, 0.5],
                            attributes: {
                                position: {
                                    array: [
                                        1000, 10, 0, 1001, 10, 0, 1000, 11, 0
                                    ]
                                },
                                normal: {
                                    array: [0, 0, 1, 0, 0, 1, 0, 0, 1]
                                }
                            },
                            index: { array: [0, 1, 2] }
                        }
                    ]
                }
            }
        })
    })

    const load = await loader.loadModel({
        origin: 'embedded',
        name: 'shifted.stp',
        format: 'step',
        payloadText: 'ISO-10303-21;',
        sourceStream: 'Models/1'
    })

    assert.deepEqual(
        load.meshPayloads[0].positions,
        new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0])
    )
})

/**
 * Verifies that a small body far away from the origin keeps its shape. The
 * buffers of a graphics card have too few digits for such coordinates.
 */
test('PcbScene3dStepLoader moves distant models before it shortens their numbers', async () => {
    const corners = [
        [0, 0, 0],
        [0.0123, 0, 0],
        [0, 0.0456, 0.0789]
    ]
    const loader = new PcbScene3dStepLoader({
        importerLoader: async () => ({
            ReadStepFile: async () => ({
                success: true,
                meshes: [
                    {
                        attributes: {
                            position: {
                                array: Float64Array.from(
                                    corners.flatMap(([x, y, z]) => [
                                        x + 100000,
                                        y - 70000,
                                        z
                                    ])
                                )
                            }
                        },
                        index: { array: new Uint32Array([0, 1, 2]) }
                    }
                ]
            })
        })
    })

    const { meshPayloads } = await loader.loadModel({
        origin: 'embedded',
        name: 'distant.step',
        payloadText: 'ISO-10303-21;',
        sourceStream: 'Models/2'
    })

    corners
        .flatMap(([x, y, z]) => [x - 0.00615, y - 0.0228, z])
        .forEach((value, index) => {
            assert.ok(
                Math.abs(meshPayloads[0].positions[index] - value) < 1e-7,
                `${index}: ${meshPayloads[0].positions[index]}`
            )
        })
})

/**
 * Verifies project-local STEP models keep their authored origin because KiCad
 * applies footprint model transforms against that raw coordinate frame.
 */
test('PcbScene3dStepLoader preserves session STEP model origins', async () => {
    const loader = new PcbScene3dStepLoader({
        importerLoader: async () => ({
            ReadStepFile() {
                return {
                    success: true,
                    meshes: [
                        {
                            name: 'body',
                            color: [0.5, 0.5, 0.5],
                            attributes: {
                                position: {
                                    array: [
                                        1000, 10, 0, 1001, 10, 0, 1000, 11, 0
                                    ]
                                },
                                normal: {
                                    array: [0, 0, 1, 0, 0, 1, 0, 0, 1]
                                }
                            },
                            index: { array: [0, 1, 2] }
                        }
                    ]
                }
            }
        })
    })

    const load = await loader.loadModel({
        origin: 'session',
        name: 'project-local.step',
        format: 'step',
        payloadText: 'ISO-10303-21;',
        relativePath: 'parts/project-local.step'
    })

    assert.deepEqual(
        load.meshPayloads[0].positions,
        new Float32Array([1000, 10, 0, 1001, 10, 0, 1000, 11, 0])
    )
})

/**
 * Verifies browser runtimes use the import worker of the installed package by
 * default, so STEP imports do not block the page.
 */
test('PcbScene3dStepLoader uses a browser STEP worker by default', async () => {
    const originalWorker = globalThis.Worker
    const createdWorkers = []
    let importerCalls = 0

    globalThis.Worker = class DefaultFakeStepWorker extends FakeStepWorker {
        /**
         * @param {string | URL} url
         * @param {WorkerOptions} options
         */
        constructor(url, options) {
            super()
            createdWorkers.push([String(url), options])
        }
    }

    const loader = new PcbScene3dStepLoader({
        importerLoader: async () => {
            importerCalls += 1
            return {
                ReadStepFile() {
                    return { success: false }
                }
            }
        }
    })

    try {
        const load = await loader.loadModel({
            origin: 'embedded',
            name: 'default-worker.step',
            format: 'step',
            payloadText: 'ISO-10303-21;DEFAULT',
            sourceStream: 'Models/13'
        })

        assert.equal(importerCalls, 0)
        assert.deepEqual(createdWorkers, [
            [
                '/node_modules/trislate/src/browser/import-worker.mjs',
                { type: 'module' }
            ]
        ])
        assert.equal(load.meshPayloads.length, 1)
    } finally {
        loader.dispose?.()
        globalThis.Worker = originalWorker
    }
})

/**
 * Verifies worker-backed STEP imports reuse one persistent worker across
 * distinct model loads.
 */
test('PcbScene3dStepLoader reuses one STEP worker across distinct model loads', async () => {
    const createdWorkers = []
    const loader = new PcbScene3dStepLoader({
        stepWorkerFactory: () => {
            const worker = new FakeStepWorker()
            createdWorkers.push(worker)
            return worker
        }
    })

    const firstLoad = await loader.loadModel({
        origin: 'embedded',
        name: 'alpha.step',
        format: 'step',
        payloadText: 'ISO-10303-21;ALPHA',
        sourceStream: 'Models/10'
    })
    const secondLoad = await loader.loadModel({
        origin: 'embedded',
        name: 'beta.step',
        format: 'step',
        payloadText: 'ISO-10303-21;BETA',
        sourceStream: 'Models/11'
    })

    assert.equal(createdWorkers.length, 1)
    assert.equal(createdWorkers[0].postedMessages.length, 2)
    assert.equal(createdWorkers[0].terminateCalls, 0)
    assert.equal(firstLoad.meshPayloads.length, 1)
    assert.equal(secondLoad.meshPayloads.length, 1)

    loader.dispose?.()
})

test('PcbScene3dStepLoader passes on how much of a STEP file has been read', async () => {
    const shares = []
    const worker = new FakeStepWorker({ progress: [0, 0.4, 0.9] })
    const loader = new PcbScene3dStepLoader({
        stepWorkerFactory: () => worker,
        onProgress: (share) => shares.push(share)
    })
    const { meshPayloads } = await loader.loadModel({
        name: 'relay.step',
        payloadText: 'ISO-10303-21;RELAY'
    })

    assert.deepEqual(shares, [0, 0.4, 0.9])
    // The numbers are not mistaken for the answer.
    assert.equal(meshPayloads.length, 1)
    assert.equal(worker.postedMessages[0].reportProgress, true)
})

test('PcbScene3dStepLoader asks for no progress when nobody listens', async () => {
    const worker = new FakeStepWorker({ progress: [0.5] })
    const loader = new PcbScene3dStepLoader({ stepWorkerFactory: () => worker })
    await loader.loadModel({ name: 'relay.step', payloadText: 'ISO-10303-21;' })

    assert.equal(worker.postedMessages[0].reportProgress, false)
})

test('PcbScene3dStepLoader retries transferred bytes before the next queued model', async () => {
    const sourceBytes = Uint8Array.of(0, 1, 2, 3, 4, 5).subarray(1, 5)
    const workers = []
    const loader = new PcbScene3dStepLoader({
        stepWorkerFactory: () => {
            const worker = new FakeStepWorker({
                failPost: workers.length === 0 ? 1 : 0
            })
            workers.push(worker)
            return worker
        }
    })
    const [first, repeated, next] = await Promise.all([
        loader.loadModel({ name: 'a.step', payloadBytes: sourceBytes }),
        loader.loadModel({ name: 'b.step', data: sourceBytes.slice() }),
        loader.loadModel({ name: 'c.step', data: Uint8Array.of(8) })
    ])

    assert.equal(first, repeated)
    assert.equal(first.meshPayloads[0].positions[3], 4)
    assert.equal(next.meshPayloads[0].positions[3], 1)
    assert.deepEqual(sourceBytes, Uint8Array.of(1, 2, 3, 4))
    assert.deepEqual(
        workers.map((worker) =>
            worker.postedMessages.map(({ buffer }) => [...buffer])
        ),
        [[[1, 2, 3, 4]], [[1, 2, 3, 4], [8]]]
    )
    assert.deepEqual(
        workers.map((worker) => worker.terminateCalls),
        [1, 0]
    )
    loader.dispose()
})

test('PcbScene3dStepLoader stops after two restarts and allows a later read', async () => {
    const workers = []
    const loader = new PcbScene3dStepLoader({
        stepWorkerFactory: () => {
            const worker = new FakeStepWorker({
                failPost: workers.length < 3 ? 1 : 0
            })
            workers.push(worker)
            return worker
        }
    })
    const model = { name: 'part.step', file: new Blob(['part']) }
    await assert.rejects(
        loader.loadModel(model),
        /part\.step: Synthetic STEP worker failure/u
    )
    assert.deepEqual(
        workers.map((worker) => worker.terminateCalls),
        [1, 1, 1]
    )
    for (const worker of workers) {
        assert.equal(worker.postedMessages.length, 1)
        assert.equal(worker.postedMessages[0].buffer.byteLength, 4)
    }
    assert.equal((await loader.loadModel(model)).meshPayloads.length, 1)
    assert.equal(workers.length, 4)
    loader.dispose()
})

test('PcbScene3dStepLoader does not restart a worker that reported progress', async () => {
    const shares = []
    let starts = 0
    const loader = new PcbScene3dStepLoader({
        stepWorkerFactory: () => {
            starts += 1
            return new FakeStepWorker({ progress: [0], failPost: 1 })
        },
        onProgress: (share) => shares.push(share)
    })
    await assert.rejects(
        loader.loadModel({ text: 'part' }),
        /Synthetic STEP worker failure/u
    )
    assert.deepEqual(shares, [0])
    assert.equal(starts, 1)
    loader.dispose()
})

test('PcbScene3dStepLoader reports errors of a worker that already read a model', async () => {
    let starts = 0
    const loader = new PcbScene3dStepLoader({
        stepWorkerFactory: () => {
            starts += 1
            return new FakeStepWorker({ failPost: 2 })
        }
    })
    await loader.loadModel({ text: 'first' })
    await assert.rejects(
        loader.loadModel({ text: 'second' }),
        /Synthetic STEP worker failure/u
    )
    assert.equal(starts, 1)
    loader.dispose()
})

test('PcbScene3dStepLoader cancels a pending restart on disposal', async () => {
    const worker = new FakeStepWorker({ failPost: 1 })
    const failed = new Promise((resolve) =>
        worker.addEventListener('error', resolve)
    )
    const loader = new PcbScene3dStepLoader({ stepWorkerFactory: () => worker })
    const stopped = assert.rejects(
        loader.loadModel({ text: 'part' }),
        /terminated/u
    )
    await failed
    // Let the loader handle the error and schedule its restart.
    await new Promise(setImmediate)
    loader.dispose()
    await stopped
    assert.equal(worker.terminateCalls, 1)
    assert.equal(worker.postedMessages.length, 1)
})

test('PcbScene3dStepLoader reports a worker resource failure and retries the next model load', async () => {
    const worker = new FakeStepWorker({ failNextMessage: true })
    const loader = new PcbScene3dStepLoader({ stepWorkerFactory: () => worker })
    const model = {
        origin: 'session',
        name: 'fake-body.step',
        format: 'step',
        payloadBytes: new Uint8Array([1, 2, 3]),
        relativePath: 'parts/fake-body.step'
    }

    await assert.rejects(
        loader.loadModel(model),
        /Importer resource could not be fetched/u
    )
    const retried = await loader.loadModel(model)
    assert.equal(retried.meshPayloads.length, 1)
    assert.equal(worker.postedMessages.length, 2)
    loader.dispose()
})

/**
 * Verifies STEP loader disposal tears down the persistent worker exactly once.
 */
test('PcbScene3dStepLoader dispose terminates its persistent STEP worker', async () => {
    const worker = new FakeStepWorker()
    const loader = new PcbScene3dStepLoader({
        stepWorkerFactory: () => worker
    })

    await loader.loadModel({
        origin: 'embedded',
        name: 'gamma.step',
        format: 'step',
        payloadText: 'ISO-10303-21;GAMMA',
        sourceStream: 'Models/12'
    })

    loader.dispose()
    loader.dispose()

    assert.equal(worker.terminateCalls, 1)
})
