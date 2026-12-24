import { PcbScene3dGeneratedGeometryBuilder } from './PcbScene3dGeneratedGeometryBuilder.mjs'
import { PcbScene3dGeometryTransfer } from './PcbScene3dGeometryTransfer.mjs'
import { PcbScene3dRuntimeHelpers } from './PcbScene3dRuntimeHelpers.mjs'

/** Owns cancellable worker geometry stages with an exact compatibility fallback. */
export class PcbScene3dGeometryWorkerClient {
    /**
     * Worker that already loads its modules for the next client.
     * @type {Worker | null}
     */
    static #prepared = null

    #worker = null
    #options
    #requests = new Map()
    #sequence = 0
    #unavailable = false
    #disposed = false
    /** Scene that the worker still has from the request before. */
    #sentScene = null

    /**
     * @param {{ workerFactory?: (() => Worker) | null, threeModuleUrl?: string, requestTimeoutMs?: number }} [options] Worker deployment options; a null factory disables workers.
     */
    constructor(options = {}) {
        this.#options = options
    }

    /**
     * Starts the worker of the next client, so that its first stage does not
     * wait for modules. Clients with an own `workerFactory` do not use it. A
     * worker that cannot load its modules is dropped, and the next client
     * starts another one.
     * @returns {void}
     */
    static prepare() {
        if (
            PcbScene3dGeometryWorkerClient.#prepared ||
            typeof globalThis.Worker !== 'function'
        ) {
            return
        }
        try {
            const worker = PcbScene3dGeometryWorkerClient.#createWorker()
            PcbScene3dGeometryWorkerClient.#prepared = worker
            const drop = () => {
                // The next client starts its own one and learns the reason.
                if (PcbScene3dGeometryWorkerClient.#prepared !== worker) return
                PcbScene3dGeometryWorkerClient.#prepared = null
                worker.terminate()
            }
            worker.addEventListener('error', drop)
            worker.addEventListener('message', ({ data }) => {
                if (data?.type === 'scene3d:geometry-unprepared') drop()
            })
            worker.postMessage({
                type: 'scene3d:geometry-prepare',
                threeModuleUrl: PcbScene3dGeometryWorkerClient.#threeModuleUrl()
            })
        } catch {
            PcbScene3dGeometryWorkerClient.#prepared = null
        }
    }

    /**
     * Tells whether stages are built beside the caller.
     * @returns {boolean}
     */
    get isRunning() {
        return Boolean(this.#worker)
    }

    /**
     * Builds a stage away from the UI thread and restores received buffers.
     * @param {any} THREE Runtime Three.js namespace, or a promise that settles with it when the materials of the stage may be created. A worker computes before that.
     * @param {'board' | 'copper'} kind Generated stage.
     * @param {object} sceneDescription Normalized scene description.
     * @param {((progress: object) => void) | undefined} [onProgress] Progress observer.
     * @returns {Promise<any>}
     */
    async build(THREE, kind, sceneDescription, onProgress) {
        this.#assertActive()
        const worker = this.#ensureWorker()
        if (worker) {
            try {
                const data = await this.#request(
                    worker,
                    kind,
                    sceneDescription,
                    onProgress
                )
                const three = await THREE
                this.#assertActive()
                return PcbScene3dGeometryTransfer.deserialize(three, data)
            } catch (error) {
                this.#assertActive()
                this.#fail(error)
            }
        }
        // A worker may be forbidden by the host CSP; retain exact geometry there.
        const three = await THREE
        await PcbScene3dRuntimeHelpers.yieldToNextFrame(globalThis)
        this.#assertActive()
        return PcbScene3dGeneratedGeometryBuilder.build(
            three,
            kind,
            sceneDescription,
            onProgress
        )
    }

    /** Terminates active work instead of leaving detached scene builds running. @returns {void} */
    dispose() {
        this.#disposed = true
        this.#fail(this.#abortError())
        this.#options = {}
    }

    /** Creates one reusable worker, isolating startup failures. @returns {Worker | null} */
    #ensureWorker() {
        if (this.#unavailable || this.#worker) return this.#worker
        try {
            if (this.#options.workerFactory === null) {
                this.#unavailable = true
                return null
            }
            if (this.#options.workerFactory)
                this.#worker = this.#options.workerFactory()
            else if (typeof globalThis.Worker === 'function')
                this.#worker = PcbScene3dGeometryWorkerClient.#takeWorker()
            if (!this.#worker) {
                this.#unavailable = true
                return null
            }
            this.#worker.addEventListener('message', (event) =>
                this.#receive(event.data)
            )
            this.#worker.addEventListener('error', (event) =>
                this.#fail(
                    new Error(event?.message || 'Geometry worker failed.')
                )
            )
            this.#worker.addEventListener('messageerror', () =>
                this.#fail(
                    new Error('Geometry worker response could not be read.')
                )
            )
        } catch (error) {
            this.#fail(error)
        }
        return this.#worker
    }

    /**
     * Returns the prepared worker, or a new one when there is none.
     * @returns {Worker}
     */
    static #takeWorker() {
        const worker =
            PcbScene3dGeometryWorkerClient.#prepared ||
            PcbScene3dGeometryWorkerClient.#createWorker()
        PcbScene3dGeometryWorkerClient.#prepared = null
        return worker
    }

    /**
     * Starts one worker under the version key of this module.
     * @returns {Worker}
     */
    static #createWorker() {
        const url = new URL('./PcbScene3dGeometryWorker.mjs', import.meta.url)
        url.search = new URL(import.meta.url).search
        return new globalThis.Worker(url, {
            type: 'module',
            name: 'pcb-generated-geometry'
        })
    }

    /**
     * Returns the address of the Three.js module for a worker.
     * @returns {string}
     */
    static #threeModuleUrl() {
        return (
            '/node_modules/three/build/three.module.js' +
            new URL(import.meta.url).search
        )
    }

    /**
     * Sends a cloneable scene subset without transferring caller-owned arrays.
     * The worker keeps it for the next stage of the same scene.
     * @param {Worker} worker Active worker.
     * @param {string} kind Geometry stage.
     * @param {object} sceneDescription Normalized scene.
     * @returns {Promise<object>}
     */
    #request(worker, kind, sceneDescription, onProgress) {
        return new Promise((resolve, reject) => {
            const requestId = 'geometry-' + ++this.#sequence
            const timeout = setTimeout(
                () => this.#fail(new Error('Geometry worker timed out.')),
                this.#options.requestTimeoutMs ?? 120000
            )
            this.#requests.set(requestId, {
                resolve,
                reject,
                timeout,
                onProgress
            })
            try {
                worker.postMessage({
                    type: 'scene3d:geometry-build',
                    requestId,
                    kind,
                    reportProgress: Boolean(onProgress),
                    threeModuleUrl:
                        this.#options.threeModuleUrl ||
                        PcbScene3dGeometryWorkerClient.#threeModuleUrl(),
                    sceneDescription:
                        this.#sentScene === sceneDescription
                            ? null
                            : PcbScene3dGeneratedGeometryBuilder.workerInput(
                                  sceneDescription
                              )
                })
                this.#sentScene = sceneDescription
            } catch (error) {
                this.#fail(error)
            }
        })
    }

    /**
     * Settles a pending request and ignores late replies after cancellation.
     * @param {object} payload Worker reply.
     * @returns {void}
     */
    #receive(payload) {
        const pending = this.#requests.get(payload?.requestId)
        if (!pending) return
        if (payload.type === 'scene3d:geometry-progress') {
            pending.onProgress?.(payload.progress)
            return
        }
        this.#requests.delete(payload.requestId)
        clearTimeout(pending.timeout)
        if (payload.type === 'scene3d:geometry-success')
            pending.resolve(payload.geometry)
        else
            pending.reject(
                new Error(payload.message || 'Geometry worker failed.')
            )
    }

    /**
     * Rejects every outstanding stage and permanently stops the failed worker.
     * @param {Error} error Failure or cancellation.
     * @returns {void}
     */
    #fail(error) {
        this.#unavailable = true
        for (const { reject, timeout } of this.#requests.values()) {
            clearTimeout(timeout)
            reject(error)
        }
        this.#requests.clear()
        this.#worker?.terminate()
        this.#worker = null
        this.#sentScene = null
    }

    /** Rejects calls on a disposed client. @returns {void} */
    #assertActive() {
        if (this.#disposed) throw this.#abortError()
    }

    /** Creates a portable abort error, including non-DOM hosts. @returns {Error} */
    #abortError() {
        const error = new Error('Generated geometry build was cancelled.')
        error.name = 'AbortError'
        return error
    }
}
