/**
 * Small runtime utilities that do not need access to private runtime state.
 */
export class PcbScene3dRuntimeHelpers {
    /**
     * Creates the viewport canvas and applies the initial display resolution.
     * @param {any} THREE Runtime graphics module.
     * @param {{width:number,height:number}} size Viewport size in CSS pixels.
     * @returns {any} WebGL renderer.
     */
    static createRenderer(THREE, size) {
        const renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: true,
            stencil: true,
            powerPreference: 'high-performance'
        })
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
        renderer.setSize(size.width, size.height, false)
        renderer.domElement.className = 'scene-3d__canvas'
        renderer.domElement.style.width = '100%'
        renderer.domElement.style.height = '100%'
        return renderer
    }

    /**
     * Yields one turn so the browser can present a rendered frame.
     * @param {typeof globalThis} globalScope Runtime global object.
     * @returns {Promise<void>}
     */
    static async yieldToNextFrame(globalScope) {
        const frameScheduler =
            globalScope?.window?.requestAnimationFrame ||
            globalScope?.requestAnimationFrame
        if (typeof frameScheduler === 'function') {
            await new Promise((resolve) => {
                frameScheduler.call(globalScope?.window || globalScope, () =>
                    resolve()
                )
            })
            return
        }

        await new Promise((resolve) => {
            globalScope?.setTimeout(resolve, 0)
        })
    }

    /**
     * Lets the tasks run that already wait for the main thread, such as input
     * and a frame that is due. Unlike timers, messages have no least delay.
     * @param {typeof globalThis} globalScope Runtime global object.
     * @returns {Promise<void>}
     */
    static async yieldToOtherTasks(globalScope) {
        if (typeof globalScope?.MessageChannel !== 'function') {
            await new Promise((resolve) => {
                globalScope?.setTimeout(resolve, 0)
            })
            return
        }

        const { port1, port2 } = new globalScope.MessageChannel()
        await new Promise((resolve) => {
            port1.onmessage = resolve
            port2.postMessage(null)
        })
        port1.close()
    }

    /**
     * Resolves the drag travel between two pointer positions.
     * @param {{ x: number, y: number }} start Pointer-down position.
     * @param {{ x: number, y: number }} end Pointer-up position.
     * @returns {number}
     */
    static pointerTravel(start, end) {
        const dx = Number(end?.x || 0) - Number(start?.x || 0)
        const dy = Number(end?.y || 0) - Number(start?.y || 0)
        return Math.hypot(dx, dy)
    }
}
