/**
 * Viewport sizing helpers for the 3D runtime.
 */
export class PcbScene3dViewportResize {
    /**
     * Observes element-level viewport size changes.
     * @param {typeof globalThis} globalRef Runtime global object.
     * @param {HTMLElement | null} viewportNode Viewport mount node.
     * @param {() => void} onResize Resize callback.
     * @returns {{ disconnect?: () => void } | null}
     */
    static observe(globalRef, viewportNode, onResize) {
        const ResizeObserverCtor = globalRef?.ResizeObserver
        if (typeof ResizeObserverCtor !== 'function' || !viewportNode) {
            return null
        }

        const observer = new ResizeObserverCtor(() => onResize())
        observer.observe(viewportNode)
        return observer
    }

    /**
     * Resolves the viewport size while guarding against zero-sized mounts.
     * Small views keep their real size: a picture with other proportions
     * would be stretched into them.
     * @param {HTMLElement | null} viewportNode Viewport mount node.
     * @returns {{ width: number, height: number }}
     */
    static resolveSize(viewportNode) {
        const rect = viewportNode?.getBoundingClientRect?.()
        return {
            width: PcbScene3dViewportResize.#pixels(rect?.width, 960),
            height: PcbScene3dViewportResize.#pixels(rect?.height, 560)
        }
    }

    /**
     * Resolves one side of the viewport in whole pixels.
     * @param {number | undefined} length Measured length.
     * @param {number} fallback Length of a view that is not laid out yet.
     * @returns {number}
     */
    static #pixels(length, fallback) {
        return Math.max(Math.round(Number(length) || fallback), 1)
    }
}
