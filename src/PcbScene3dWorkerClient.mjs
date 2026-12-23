/**
 * Browser-side client wrapper for the dedicated 3D scene prep worker.
 */
export class PcbScene3dWorkerClient {
    /** @type {(() => Worker) | null} */
    #createWorker

    /** @type {Worker | null} */
    #worker

    /** @type {number} */
    #requestSequence

    /** @type {Map<string, { resolve: (sceneDescription: any) => void, reject: (error: Error) => void }>} */
    #pendingRequests

    /**
     * @param {(() => Worker) | null} workerFactory
     */
    constructor(workerFactory) {
        this.#createWorker = workerFactory || null
        this.#worker = null
        this.#requestSequence = 1
        this.#pendingRequests = new Map()
        this.#ensureWorker()
    }

    /**
     * Sends one 3D scene prep request through the worker.
     * @param {any} documentModel
     * @param {any[]} [sessionAssets]
     * @returns {Promise<any>}
     */
    prepareScene(documentModel, sessionAssets = [], onProgress) {
        return new Promise((resolve, reject) => {
            this.#ensureWorker()
            if (!this.#worker) {
                reject(new Error('3D scene worker is unavailable.'))
                return
            }

            const requestId = 'scene3d-request-' + this.#requestSequence++
            this.#pendingRequests.set(requestId, {
                resolve,
                reject,
                onProgress
            })
            try {
                this.#worker.postMessage({
                    type: 'scene3d:prepare',
                    requestId,
                    documentModel,
                    sessionAssets,
                    reportProgress: Boolean(onProgress)
                })
            } catch (error) {
                // A synchronous clone failure will never receive a response.
                this.#pendingRequests.delete(requestId)
                reject(error)
            }
        })
    }

    /**
     * Releases the worker and rejects any pending requests.
     * @returns {void}
     */
    dispose() {
        this.#pendingRequests.forEach(({ reject }) => {
            reject(new Error('3D scene worker terminated.'))
        })
        this.#pendingRequests.clear()
        this.#worker?.terminate()
        this.#worker = null
        this.#createWorker = null
    }

    /**
     * Creates the backing worker and event listeners when there is none.
     * @returns {void}
     */
    #ensureWorker() {
        if (!this.#createWorker || this.#worker) {
            return
        }

        const worker = this.#createWorker()
        this.#worker = worker
        worker.addEventListener('message', (event) => {
            this.#handleWorkerMessage(event?.data || {})
        })
        worker.addEventListener('error', (event) => {
            this.#handleWorkerFailure(worker, event)
        })
    }

    /**
     * Tells the waiting requests about a failure. A worker that fails while
     * nobody waits did not start, and a request to it would never be
     * answered, so the next request gets a new one.
     * @param {Worker} worker Worker that failed.
     * @param {{ message?: string }} event Error event.
     * @returns {void}
     */
    #handleWorkerFailure(worker, event) {
        if (this.#worker !== worker) return
        if (!this.#pendingRequests.size) {
            worker.terminate()
            this.#worker = null
            return
        }
        this.#rejectAllPending(
            new Error(
                '3D scene worker failed: ' +
                    String(event?.message || 'Unknown error.')
            )
        )
    }

    /**
     * Routes one worker payload to the matching pending request.
     * @param {{ type?: string, requestId?: string, sceneDescription?: any, message?: string }} payload
     * @returns {void}
     */
    #handleWorkerMessage(payload) {
        const requestId = String(payload?.requestId || '')
        const pendingRequest = this.#pendingRequests.get(requestId) || null
        if (!pendingRequest) {
            return
        }

        if (payload.type === 'scene3d:progress') {
            pendingRequest.onProgress?.(payload.progress)
            return
        }
        this.#pendingRequests.delete(requestId)
        this.#releaseIdleWorker()
        if (payload?.type === 'scene3d:success') {
            pendingRequest.resolve(payload.sceneDescription || {})
            return
        }

        pendingRequest.reject(
            new Error(payload?.message || '3D scene worker failed.')
        )
    }

    /**
     * Ends the worker when nobody waits for it anymore. An idle worker keeps
     * its copy of the document, and all threads of a page share one memory
     * limit that the geometry of large boards needs. The next request starts
     * a new worker.
     * @returns {void}
     */
    #releaseIdleWorker() {
        if (this.#pendingRequests.size) return
        this.#worker?.terminate()
        this.#worker = null
    }

    /**
     * Rejects every unresolved worker request with one shared error.
     * @param {Error} error
     * @returns {void}
     */
    #rejectAllPending(error) {
        this.#pendingRequests.forEach(({ reject }) => {
            reject(error)
        })
        this.#pendingRequests.clear()
    }
}
