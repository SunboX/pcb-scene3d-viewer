import { PcbScene3dGitLfsPointer } from './PcbScene3dGitLfsPointer.mjs'
import { PcbScene3dModelContent } from './PcbScene3dModelContent.mjs'
import { PcbScene3dStepImporterLoader } from './PcbScene3dStepImporterLoader.mjs'

/**
 * Import settings of the viewer. The deflection is a share of the model size.
 */
const IMPORT_PARAMETERS = Object.freeze({
    linearUnit: 'inch',
    linearDeflectionType: 'bounding_box_ratio',
    linearDeflection: 0.0015,
    angularDeflection: 0.35
})

/** Time in milliseconds to let a broken connection recover between starts. */
const WORKER_RETRY_DELAYS = [100, 400]

/** A worker raised an error before its first sign of progress or result. */
class WorkerStartupError extends Error {}

/**
 * Browser-side STEP mesh loader backed by Trislate.
 */
export class PcbScene3dStepLoader {
    /** @type {() => Promise<{ ReadStepFile?: (content: Uint8Array, params: Record<string, any> | null) => any }>} */
    #importerLoader

    /** @type {(() => Worker) | null} */
    #stepWorkerFactory

    /** @type {{ content: string | object, bytes: Uint8Array | null, isRecentered: boolean, result: Promise<{ meshPayloads: { name: string, color: number[] | null, positions: ArrayLike<number>, normals: ArrayLike<number>, indices: ArrayLike<number>, faceColors: { first: number, last: number, color: number[] | null }[] }[] }> }[]} */
    #readings

    /** @type {Worker | null} */
    #stepWorker

    #workerHasResponded = false

    /** @type {(() => void) | null} */
    #cancelRetry = null

    /** @type {{ resolve: (result: any) => void, reject: (error: Error) => void } | null} */
    #activeWorkerRequest

    /** @type {Promise<void>} */
    #workerRequestChain

    /** @type {(event: any) => void} */
    #boundWorkerMessage

    /** @type {(event: any) => void} */
    #boundWorkerError

    /** @type {boolean} */
    #isDisposed

    /** @type {((share: number) => void) | null} */
    #onProgress

    /**
     * @param {{ onProgress?: ((share: number) => void) | null, importerLoader?: () => Promise<{ ReadStepFile?: (content: Uint8Array, params: Record<string, any> | null) => any }>, stepWorkerFactory?: (() => Worker) | null }} [options]
     */
    constructor(options = {}) {
        this.#importerLoader =
            options.importerLoader ||
            (() => PcbScene3dStepLoader.#loadBrowserImporter())
        this.#stepWorkerFactory =
            options.stepWorkerFactory === undefined
                ? PcbScene3dStepLoader.#resolveDefaultStepWorkerFactory()
                : options.stepWorkerFactory
        this.#readings = []
        this.#stepWorker = null
        this.#activeWorkerRequest = null
        this.#workerRequestChain = Promise.resolve()
        this.#boundWorkerMessage = (event) => this.#handleWorkerMessage(event)
        this.#boundWorkerError = (event) => this.#handleWorkerError(event)
        this.#isDisposed = false
        this.#onProgress = options.onProgress || null
    }

    /**
     * Releases any persistent STEP worker owned by this loader, and the models
     * that it has read.
     * @returns {void}
     */
    dispose() {
        if (this.#isDisposed) {
            return
        }

        this.#isDisposed = true
        this.#readings = []
        this.#cancelRetry?.()
        this.#rejectActiveWorkerRequest(
            new Error('STEP importer worker terminated.')
        )
        this.#disposeWorker()
    }

    /**
     * Loads one STEP model and normalizes it into triangle payloads. Many parts
     * share a model, so the loader reads every content only once. It does not
     * go by the name, stream or path of a model, because other boards use the
     * same ones for different models.
     * @param {{ origin?: string, preserveSourceOrigin?: boolean, name?: string, sourceStream?: string, relativePath?: string, payloadText?: string, text?: string, payloadBytes?: any, bytes?: any, data?: any, file?: Blob | File | Uint8Array | ArrayBuffer | null }} model Model. Its content must not change as long as the loader is used.
     * @returns {Promise<{ meshPayloads: { name: string, color: number[] | null, positions: ArrayLike<number>, normals: ArrayLike<number>, indices: ArrayLike<number>, faceColors: { first: number, last: number, color: number[] | null }[] }[] }>}
     */
    async loadModel(model) {
        try {
            const content = PcbScene3dStepLoader.#resolveContent(model)
            if (!content) throw PcbScene3dModelContent.unavailableError('STEP')
            return await this.#readOnce(
                content,
                PcbScene3dStepLoader.#shouldNormalizeModelOrigin(model)
            )
        } catch (error) {
            // Keep missing-content failures typed so callers can still defer
            // them instead of reporting them as STEP import failures.
            if (PcbScene3dModelContent.isUnavailableError(error)) {
                throw error
            }
            throw new Error(
                'STEP import failed for ' +
                    PcbScene3dStepLoader.#resolveModelName(model) +
                    ': ' +
                    String(error?.message || error || 'Unknown error.'),
                { cause: error }
            )
        }
    }

    /**
     * Returns the meshes of a content that was read before, or starts to read
     * it. A failed attempt is forgotten, so the next request tries again.
     * @param {string | object} content Text, bytes or file of a model.
     * @param {boolean} isRecentered Whether a distant model moves to its origin.
     * @returns {Promise<{ meshPayloads: object[] }>}
     */
    #readOnce(content, isRecentered) {
        const bytes = PcbScene3dStepLoader.#byteView(content)
        const readings = this.#readings.filter(
            (reading) => reading.isRecentered === isRecentered
        )
        // The parts of a board bring the same text, bytes or file again. Only
        // another copy of the board has bytes of its own that are equal.
        const known =
            readings.find((reading) => reading.content === content) ||
            readings.find((reading) =>
                PcbScene3dStepLoader.#hasSameBytes(reading.bytes, bytes)
            )
        if (known) {
            Object.assign(known, { content, bytes })
            return known.result
        }

        const reading = {
            content,
            bytes,
            isRecentered,
            result: this.#read(content, isRecentered)
        }
        this.#readings.push(reading)
        reading.result.catch(() => {
            this.#readings = this.#readings.filter((entry) => entry !== reading)
        })
        return reading.result
    }

    /**
     * Reads the content of one STEP model.
     * @param {string | object} content Text, bytes or file of a model.
     * @param {boolean} isRecentered Whether a distant model moves to its origin.
     * @returns {Promise<{ meshPayloads: { name: string, color: number[] | null, positions: Float32Array, normals: Float32Array, indices: Uint32Array, faceColors: { first: number, last: number, color: number[] | null }[] }[] }>}
     */
    async #read(content, isRecentered) {
        const result = await this.#readImporterResult(content)
        if (result?.success === false && result.error) {
            throw new Error(String(result.error))
        }

        const meshPayloads = Array.isArray(result?.meshes)
            ? result.meshes
                  .map((mesh) =>
                      PcbScene3dStepLoader.#normalizeMeshPayload(mesh)
                  )
                  .filter(Boolean)
            : []

        if (!result?.success || !meshPayloads.length) {
            throw new Error('Importer returned no mesh payloads.')
        }

        return {
            meshPayloads: (isRecentered
                ? PcbScene3dStepLoader.#normalizeModelOrigin(meshPayloads)
                : meshPayloads
            ).map((meshPayload) =>
                PcbScene3dStepLoader.#withDrawableBuffers(meshPayload)
            )
        }
    }

    /**
     * Reads one importer result in a worker, or in the page where no worker
     * exists.
     * @param {string | object} content Text, bytes or file of a model.
     * @returns {Promise<any>}
     */
    async #readImporterResult(content) {
        const bytes = await PcbScene3dStepLoader.#contentBytes(content)
        PcbScene3dGitLfsPointer.assertContent(bytes)
        if (this.#stepWorkerFactory) {
            const pendingResult = this.#workerRequestChain.then(() =>
                this.#readWithWorker(content, bytes)
            )
            this.#workerRequestChain = pendingResult.then(
                () => undefined,
                () => undefined
            )
            return await pendingResult
        }

        const importer = await this.#importerLoader()
        if (typeof importer?.ReadStepFile !== 'function') {
            throw new Error('STEP importer is unavailable.')
        }

        return await importer.ReadStepFile(bytes, { ...IMPORT_PARAMETERS })
    }

    /**
     * Keeps the same place in the queue while a new worker loads the reader.
     * A browser can remember a failed module import for the worker's lifetime.
     * @param {string | object} content Original text, bytes or file of a model.
     * @param {Uint8Array} bytes Transferable copy for the first attempt.
     * @returns {Promise<any>}
     */
    async #readWithWorker(content, bytes) {
        for (let attempt = 0; ; attempt += 1) {
            try {
                return await this.#readImporterResultWithPersistentWorker(bytes)
            } catch (error) {
                const delay = WORKER_RETRY_DELAYS[attempt]
                if (
                    !(error instanceof WorkerStartupError) ||
                    !delay ||
                    this.#isDisposed
                ) {
                    throw error
                }
                await this.#waitForRetry(delay)
                // Posting the first copy transferred its buffer to the worker.
                bytes = await PcbScene3dStepLoader.#contentBytes(content)
            }
        }
    }

    /**
     * Waits for the next start unless the loader is disposed in the meantime.
     * @param {number} delay Wait in milliseconds.
     * @returns {Promise<void>}
     */
    async #waitForRetry(delay) {
        await new Promise((resolve, reject) => {
            const timer = setTimeout(resolve, delay)
            this.#cancelRetry = () => {
                clearTimeout(timer)
                reject(new Error('STEP importer worker terminated.'))
            }
        }).finally(() => {
            this.#cancelRetry = null
        })
    }

    /**
     * Reads one importer result through the loader-owned persistent worker.
     * Requests are serialized, so every answer belongs to the active request.
     * @param {Uint8Array} content
     * @returns {Promise<any>}
     */
    async #readImporterResultWithPersistentWorker(content) {
        const stepWorker = this.#ensurePersistentWorker()

        return await new Promise((resolve, reject) => {
            this.#activeWorkerRequest = { resolve, reject }
            stepWorker.postMessage(
                {
                    format: 'step',
                    buffer: content,
                    params: { ...IMPORT_PARAMETERS },
                    reportProgress: this.#onProgress !== null
                },
                [content.buffer]
            )
        })
    }

    /**
     * Creates the persistent STEP worker once and reuses it across imports.
     * @returns {Worker}
     */
    #ensurePersistentWorker() {
        if (this.#isDisposed) {
            throw new Error('STEP importer loader has been disposed.')
        }

        if (this.#stepWorker) {
            return this.#stepWorker
        }

        const stepWorker = this.#stepWorkerFactory?.()
        if (!stepWorker) {
            throw new Error('STEP importer worker is unavailable.')
        }

        stepWorker.addEventListener?.('message', this.#boundWorkerMessage)
        stepWorker.addEventListener?.('error', this.#boundWorkerError)
        this.#stepWorker = stepWorker
        this.#workerHasResponded = false

        return stepWorker
    }

    /**
     * Routes the active worker response back to the pending import promise. The
     * worker tells the finished share of a longer import before it answers.
     * @param {{ data?: { result?: any, progress?: number } }} event
     * @returns {void}
     */
    #handleWorkerMessage(event) {
        this.#workerHasResponded = true
        if (!event?.data?.result && event?.data?.progress >= 0) {
            this.#onProgress?.(event.data.progress)
            return
        }

        const activeRequest = this.#activeWorkerRequest
        this.#activeWorkerRequest = null
        activeRequest?.resolve(event?.data?.result || {})
    }

    /**
     * Rejects the active worker request and resets the worker after an error.
     * @param {{ message?: string }} event
     * @returns {void}
     */
    #handleWorkerError(event) {
        const message = String(event?.message || 'STEP importer worker failed.')
        this.#rejectActiveWorkerRequest(
            this.#workerHasResponded
                ? new Error(message)
                : new WorkerStartupError(message)
        )
        this.#disposeWorker()
    }

    /**
     * Rejects the active worker request if one is still pending.
     * @param {Error} error
     * @returns {void}
     */
    #rejectActiveWorkerRequest(error) {
        const activeRequest = this.#activeWorkerRequest
        this.#activeWorkerRequest = null
        activeRequest?.reject(error)
    }

    /**
     * Terminates the persistent worker and clears its event listeners.
     * @returns {void}
     */
    #disposeWorker() {
        if (!this.#stepWorker) {
            return
        }

        this.#stepWorker.removeEventListener?.(
            'message',
            this.#boundWorkerMessage
        )
        this.#stepWorker.removeEventListener?.('error', this.#boundWorkerError)
        this.#stepWorker.terminate?.()
        this.#stepWorker = null
    }

    /**
     * Resolves one human-readable model name.
     * @param {{ name?: string, relativePath?: string, sourceStream?: string }} model
     * @returns {string}
     */
    static #resolveModelName(model) {
        return String(
            model?.name || model?.relativePath || model?.sourceStream || 'model'
        )
    }

    /**
     * Resolves the content of a STEP model: embedded text, bytes, or a session
     * file.
     * @param {{ payloadText?: string, text?: string, payloadBytes?: any, bytes?: any, data?: any, file?: Blob | File | Uint8Array | ArrayBuffer | null }} model
     * @returns {string | object | null} Content as the model holds it, or null without one.
     */
    static #resolveContent(model) {
        const text = [model?.payloadText, model?.text].find(
            (value) => typeof value === 'string'
        )
        return (
            text ||
            [model?.payloadBytes, model?.bytes, model?.data, model?.file].find(
                (value) =>
                    PcbScene3dStepLoader.#byteView(value) ||
                    typeof value?.arrayBuffer === 'function'
            ) ||
            null
        )
    }

    /**
     * Copies the content of a model into bytes that a worker may take over.
     * @param {string | object} content Text, bytes or file of a model.
     * @returns {Promise<Uint8Array>}
     */
    static async #contentBytes(content) {
        if (typeof content === 'string') {
            return new TextEncoder().encode(content)
        }
        return (
            PcbScene3dStepLoader.#byteView(content) ||
            new Uint8Array(await content.arrayBuffer())
        ).slice()
    }

    /**
     * Tells whether two models have the same bytes. A host may give the bytes
     * of an earlier model away, which empties its view.
     * @param {Uint8Array | null} left Bytes of a model, or null for a text or a file.
     * @param {Uint8Array | null} right Bytes of another model, or null.
     * @returns {boolean}
     */
    static #hasSameBytes(left, right) {
        if (!left?.length || left.length !== right?.length) return false
        for (let index = 0; index < left.length; index += 1) {
            if (left[index] !== right[index]) return false
        }
        return true
    }

    /**
     * Views binary data as bytes.
     * @param {any} value Candidate byte source.
     * @returns {Uint8Array | null} Null for anything else, such as a file.
     */
    static #byteView(value) {
        if (value instanceof ArrayBuffer) return new Uint8Array(value)
        return PcbScene3dStepLoader.#isTypedNumberArray(value)
            ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
            : null
    }

    /**
     * Normalizes one importer mesh into serializable numeric arrays.
     * @param {any} mesh
     * @returns {{ name: string, color: number[] | null, positions: ArrayLike<number>, normals: ArrayLike<number>, indices: ArrayLike<number>, faceColors: { first: number, last: number, color: number[] | null }[] } | null}
     */
    static #normalizeMeshPayload(mesh) {
        const positions = PcbScene3dStepLoader.#normalizeNumberSequence(
            mesh?.attributes?.position?.array
        )
        const normals = PcbScene3dStepLoader.#normalizeNumberSequence(
            mesh?.attributes?.normal?.array
        )
        const indices = PcbScene3dStepLoader.#normalizeNumberSequence(
            mesh?.index?.array
        )
        if (!positions.length || !indices.length) {
            return null
        }

        const color =
            Array.isArray(mesh?.color) && mesh.color.length >= 3
                ? mesh.color.slice(0, 3).map((channel) => Number(channel || 0))
                : null
        const faces = Array.isArray(mesh?.brep_faces) ? mesh.brep_faces : []

        return {
            name: String(mesh?.name || ''),
            color,
            positions,
            normals,
            indices,
            faceColors: PcbScene3dStepLoader.#joinFaceColorRanges(
                faces
                    .map((face) =>
                        PcbScene3dStepLoader.#normalizeFaceColorRange(face)
                    )
                    .filter(Boolean)
            )
        }
    }

    /**
     * Joins neighboring faces of one color. The view draws every range on its
     * own, and a part can have thousands of faces.
     * @param {{ first: number, last: number, color: number[] | null }[]} ranges Ranges in the order of the triangles.
     * @returns {{ first: number, last: number, color: number[] | null }[]}
     */
    static #joinFaceColorRanges(ranges) {
        const joined = []
        for (const range of ranges) {
            const previous = joined.at(-1)
            if (
                previous &&
                previous.last + 1 === range.first &&
                String(previous.color) === String(range.color)
            ) {
                previous.last = range.last
            } else {
                joined.push({ ...range })
            }
        }
        return joined
    }

    /**
     * Stores the coordinates with the precision of a graphics card. The
     * importer delivers twice as many bytes.
     * @param {{ name: string, color: number[] | null, positions: ArrayLike<number>, normals: ArrayLike<number>, indices: ArrayLike<number>, faceColors: { first: number, last: number, color: number[] | null }[] }} meshPayload Mesh with its final coordinates.
     * @returns {{ name: string, color: number[] | null, positions: Float32Array, normals: Float32Array, indices: Uint32Array, faceColors: { first: number, last: number, color: number[] | null }[] }}
     */
    static #withDrawableBuffers(meshPayload) {
        const convert = (values, BufferType) =>
            values instanceof BufferType ? values : new BufferType(values)

        return {
            ...meshPayload,
            positions: convert(meshPayload.positions, Float32Array),
            normals: convert(meshPayload.normals, Float32Array),
            indices: convert(meshPayload.indices, Uint32Array)
        }
    }

    /**
     * Normalizes one numeric sequence while preserving already-typed arrays.
     * @param {ArrayLike<number> | null | undefined} source Source sequence.
     * @returns {ArrayLike<number>}
     */
    static #normalizeNumberSequence(source) {
        if (PcbScene3dStepLoader.#isTypedNumberArray(source)) {
            return source
        }

        return Array.from(source || []).map((value) => Number(value || 0))
    }

    /**
     * Returns true when a sequence is a typed numeric array.
     * @param {unknown} source Candidate sequence.
     * @returns {boolean}
     */
    static #isTypedNumberArray(source) {
        return ArrayBuffer.isView(source) && !(source instanceof DataView)
    }

    /**
     * Normalizes one STEP face-color range into serializable numeric values.
     * @param {any} faceColor
     * @returns {{ first: number, last: number, color: number[] | null } | null}
     */
    static #normalizeFaceColorRange(faceColor) {
        const first = Number(faceColor?.first)
        const last = Number(faceColor?.last)

        if (
            !Number.isInteger(first) ||
            !Number.isInteger(last) ||
            last < first
        ) {
            return null
        }

        return {
            first,
            last,
            color:
                Array.isArray(faceColor?.color) && faceColor.color.length >= 3
                    ? faceColor.color
                          .slice(0, 3)
                          .map((channel) => Number(channel || 0))
                    : null
        }
    }

    /**
     * Re-centers STEP payloads whose XY coordinates are obviously stored far
     * away from the local origin, which happens for some embedded Altium
     * models that retain absolute CAD world offsets.
     * @param {{ name: string, color: number[] | null, positions: ArrayLike<number>, normals: ArrayLike<number>, indices: ArrayLike<number>, faceColors: { first: number, last: number, color: number[] | null }[] }[]} meshPayloads
     * @returns {{ name: string, color: number[] | null, positions: ArrayLike<number>, normals: ArrayLike<number>, indices: ArrayLike<number>, faceColors: { first: number, last: number, color: number[] | null }[] }[]}
     */
    static #normalizeModelOrigin(meshPayloads) {
        const bounds = PcbScene3dStepLoader.#measureModelBounds(meshPayloads)
        if (!bounds) {
            return meshPayloads
        }

        const maxDimension = Math.max(
            bounds.maxX - bounds.minX,
            bounds.maxY - bounds.minY,
            bounds.maxZ - bounds.minZ,
            0.000001
        )
        const centerX = (bounds.minX + bounds.maxX) / 2
        const centerY = (bounds.minY + bounds.maxY) / 2
        const shouldNormalize =
            Math.max(Math.abs(centerX), Math.abs(centerY)) > maxDimension * 1.5

        if (!shouldNormalize) {
            return meshPayloads
        }

        return meshPayloads.map((meshPayload) => ({
            ...meshPayload,
            positions: PcbScene3dStepLoader.#recenterPositions(
                meshPayload.positions,
                centerX,
                centerY
            )
        }))
    }

    /**
     * Recenters one position buffer while keeping the source array family.
     * @param {ArrayLike<number>} positions Position sequence.
     * @param {number} centerX X center to subtract.
     * @param {number} centerY Y center to subtract.
     * @returns {ArrayLike<number>}
     */
    static #recenterPositions(positions, centerX, centerY) {
        const normalizedPositions = PcbScene3dStepLoader.#isTypedNumberArray(
            positions
        )
            ? new positions.constructor(positions)
            : Array.from(positions || [])

        for (let index = 0; index < normalizedPositions.length; index += 1) {
            if (index % 3 === 0) {
                normalizedPositions[index] =
                    Number(normalizedPositions[index] || 0) - centerX
            } else if (index % 3 === 1) {
                normalizedPositions[index] =
                    Number(normalizedPositions[index] || 0) - centerY
            }
        }

        return normalizedPositions
    }

    /**
     * Checks whether imported STEP coordinates should be recentered.
     * Project-local KiCad models keep their authored origin because KiCad
     * applies model offsets and rotations against that raw model frame.
     * @param {{ origin?: string, preserveSourceOrigin?: boolean }} model
     * @returns {boolean}
     */
    static #shouldNormalizeModelOrigin(model) {
        return (
            !model?.preserveSourceOrigin &&
            String(model?.origin || '').toLowerCase() === 'embedded'
        )
    }

    /**
     * Measures the combined bounds across all normalized STEP meshes.
     * @param {{ positions: ArrayLike<number> }[]} meshPayloads
     * @returns {{ minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number } | null}
     */
    static #measureModelBounds(meshPayloads) {
        let minX = Number.POSITIVE_INFINITY
        let minY = Number.POSITIVE_INFINITY
        let minZ = Number.POSITIVE_INFINITY
        let maxX = Number.NEGATIVE_INFINITY
        let maxY = Number.NEGATIVE_INFINITY
        let maxZ = Number.NEGATIVE_INFINITY

        meshPayloads.forEach((meshPayload) => {
            meshPayload.positions.forEach((value, index) => {
                const numericValue = Number(value || 0)

                if (index % 3 === 0) {
                    minX = Math.min(minX, numericValue)
                    maxX = Math.max(maxX, numericValue)
                } else if (index % 3 === 1) {
                    minY = Math.min(minY, numericValue)
                    maxY = Math.max(maxY, numericValue)
                } else {
                    minZ = Math.min(minZ, numericValue)
                    maxZ = Math.max(maxZ, numericValue)
                }
            })
        })

        if (
            !Number.isFinite(minX) ||
            !Number.isFinite(minY) ||
            !Number.isFinite(minZ) ||
            !Number.isFinite(maxX) ||
            !Number.isFinite(maxY) ||
            !Number.isFinite(maxZ)
        ) {
            return null
        }

        return {
            minX,
            minY,
            minZ,
            maxX,
            maxY,
            maxZ
        }
    }

    /**
     * Loads the importer module once per page.
     * @returns {Promise<{ ReadStepFile?: (content: Uint8Array, params: Record<string, any> | null) => any }>}
     */
    static async #loadBrowserImporter() {
        return await PcbScene3dStepImporterLoader.loadCached({
            moduleUrl: PcbScene3dStepLoader.#versionedUrl(
                '/node_modules/trislate/src/index.mjs'
            )
        })
    }

    /**
     * Creates a default browser worker factory when Web Workers are available.
     * @returns {(() => Worker) | null}
     */
    static #resolveDefaultStepWorkerFactory() {
        if (typeof globalThis.Worker !== 'function') {
            return null
        }

        return () =>
            new globalThis.Worker(
                PcbScene3dStepLoader.#versionedUrl(
                    '/node_modules/trislate/src/browser/import-worker.mjs'
                ),
                { type: 'module' }
            )
    }

    /**
     * Adds the current app version to the URL of an importer module.
     * @param {string} url Module URL.
     * @returns {string}
     */
    static #versionedUrl(url) {
        const versionKey = new URL(import.meta.url).searchParams.get('v') || ''
        return versionKey ? url + '?v=' + encodeURIComponent(versionKey) : url
    }
}
