import { PcbScene3dGeneratedGeometryBuilder } from './PcbScene3dGeneratedGeometryBuilder.mjs'
import { PcbScene3dGeometryTransfer } from './PcbScene3dGeometryTransfer.mjs'

/** Dedicated worker boundary for exact generated board and copper geometry. */
export class PcbScene3dGeometryWorker {
    /** Scene of the last request, which later stages may use again. */
    static #scene = null

    /**
     * Builds and transfers one stage, returning serializable failures. A
     * request to prepare loads the module that every stage needs, and is only
     * answered when that fails.
     * @param {object} payload Worker request.
     * @returns {Promise<void>}
     */
    static async handle(payload) {
        if (payload?.type === 'scene3d:geometry-prepare') {
            try {
                await import(payload.threeModuleUrl)
            } catch {
                globalThis.postMessage({ type: 'scene3d:geometry-unprepared' })
            }
            return
        }
        if (payload?.type !== 'scene3d:geometry-build') return
        let root = null
        this.#scene = payload.sceneDescription ?? this.#scene
        try {
            const THREE = await import(payload.threeModuleUrl)
            root = PcbScene3dGeneratedGeometryBuilder.build(
                THREE,
                payload.kind,
                this.#scene,
                payload.reportProgress
                    ? (progress) =>
                          globalThis.postMessage({
                              type: 'scene3d:geometry-progress',
                              requestId: payload.requestId,
                              progress
                          })
                    : undefined
            )
            const { payload: geometry, transferables } =
                PcbScene3dGeometryTransfer.serialize(root)
            globalThis.postMessage(
                {
                    type: 'scene3d:geometry-success',
                    requestId: payload.requestId,
                    geometry
                },
                transferables
            )
        } catch (error) {
            globalThis.postMessage({
                type: 'scene3d:geometry-error',
                requestId: payload.requestId,
                message: String(error?.message || error)
            })
        } finally {
            PcbScene3dGeometryTransfer.dispose(root)
        }
    }
}

globalThis.addEventListener('message', (event) => {
    PcbScene3dGeometryWorker.handle(event.data)
})
