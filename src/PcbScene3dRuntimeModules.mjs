/** Modules that a 3D view loads when it opens, or a little before. */
export class PcbScene3dRuntimeModules {
    /** @type {Promise<{ THREE: any, OrbitControls: any }> | null} */
    static #loading = null

    /**
     * Loads the browser Three.js modules once for all views of a page.
     * @returns {Promise<{ THREE: any, OrbitControls: any }>}
     */
    static load() {
        this.#loading ??= PcbScene3dRuntimeModules.#import().catch((error) => {
            // The next view tries again.
            this.#loading = null
            throw error
        })
        return this.#loading
    }

    /**
     * Imports the modules under the version key of this module.
     * @returns {Promise<{ THREE: any, OrbitControls: any }>}
     */
    static async #import() {
        const versionKey = new URL(import.meta.url).searchParams.get('v') || ''
        const suffix = versionKey ? '?v=' + encodeURIComponent(versionKey) : ''
        const [THREE, { OrbitControls }] = await Promise.all([
            import('/node_modules/three/build/three.module.js' + suffix),
            import(
                '/node_modules/three/examples/jsm/controls/OrbitControls.js' +
                    suffix
            )
        ])
        return { THREE, OrbitControls }
    }
}
