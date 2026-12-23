import { PcbScene3dGeometryWorkerClient } from './PcbScene3dGeometryWorkerClient.mjs'
import { PcbScene3dRuntimeModules } from './PcbScene3dRuntimeModules.mjs'

/** Gets what a 3D view needs besides its scene before the view opens. */
export class PcbScene3dPreloader {
    /**
     * Loads the modules of the 3D view and starts the worker that builds the
     * board of the next view. Does nothing where no view can open.
     * @returns {Promise<void>} Settles when the modules are there, and rejects when they cannot be loaded.
     */
    static async preload() {
        if (typeof window === 'undefined' || typeof document === 'undefined') {
            return
        }
        PcbScene3dGeometryWorkerClient.prepare()
        await PcbScene3dRuntimeModules.load()
    }
}
