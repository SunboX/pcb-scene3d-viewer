import { PcbScene3dGeometryTransfer } from './PcbScene3dGeometryTransfer.mjs'
import { PcbScene3dGeometryWorkerClient } from './PcbScene3dGeometryWorkerClient.mjs'
import { PcbScene3dNetHighlightPass } from './PcbScene3dNetHighlightPass.mjs'

// Large plane fills would cover the routes the user is following.
const COPPER = ['tracks', 'arcs', 'pads', 'vias']

/**
 * Isolates a single net using the same copper factories as the board. The
 * separate meshes never contribute to picking, camera bounds or exports.
 */
export class PcbScene3dNetHighlight {
    #redraw
    #workerOptions
    #worker = null
    #name = ''
    #requested = false
    #pending = false
    #pass = null

    /**
     * @param {() => void} redraw Repaint once new copper or colors are ready.
     * @param {object} [workerOptions] Geometry worker options of the host.
     */
    constructor(redraw, workerOptions) {
        this.#redraw = redraw
        this.#workerOptions = workerOptions
    }

    /**
     * Keeps the worker warm between selections unless it is still busy with
     * an obsolete net. Empty names release all resources.
     * @param {string} name Exact board net name, or empty to clear.
     * @returns {boolean} Whether the displayed selection changed.
     */
    select(name) {
        const next = String(name ?? '').trim()
        if (next === this.#name) return false
        if (!next || this.#pending) {
            this.#worker?.dispose()
            this.#worker = null
        }
        this.#pass?.dispose()
        this.#pass = null
        this.#name = next
        this.#pending = false
        this.#requested = false
        return true
    }

    /**
     * Keeps the depth-tested outlines of visible parts when highlighting.
     * @param {any} renderer Host renderer.
     * @param {any} scene Live Three.js scene.
     * @param {any} camera Current board camera.
     * @param {Map<string, any>} groups Runtime groups.
     * @param {boolean} visible Copper visibility.
     */
    drawScene(renderer, scene, camera, groups, visible) {
        if (this.#pass && visible)
            this.#pass.drawScene(renderer, scene, camera, groups)
        else renderer.render(scene, camera)
    }

    /**
     * Composites beneath visible components. Hidden copper never dims the scene.
     * @param {any} THREE Three.js namespace.
     * @param {any} renderer Host renderer.
     * @param {any} camera Current perspective or inspection camera.
     * @param {any} root Board transform after the normal render.
     * @param {object} scene Normalized scene.
     * @param {boolean} visible Copper visibility.
     */
    render(THREE, renderer, camera, root, scene, visible) {
        if (!visible || !this.#name) return
        if (!this.#requested) {
            this.#requested = true
            const detail = {}
            for (const key of COPPER) {
                detail[key] = (scene.detail?.[key] || []).filter(
                    (item) =>
                        String(
                            item?.selectionNetName ?? item?.netName ?? ''
                        ).trim() === this.#name
                )
            }
            if (!COPPER.some((key) => detail[key].length)) return
            // Look through the mask. A tented via normally shows just the
            // rings on the faces. In a tilted view its barrel joins them.
            detail.vias = detail.vias.map((via) => ({
                ...via,
                isTentingTop: false,
                isTentingBottom: false
            }))
            for (const key of ['tracks', 'arcs']) {
                detail[key] = detail[key].map((row) => ({
                    ...row,
                    hasSolderMask: false
                }))
            }
            this.#build(THREE, { ...scene, detail })
        }
        this.#pass?.render(renderer, camera, root.matrixWorld)
    }

    /** Releases detached geometry, its worker and the off-screen buffer. */
    dispose() {
        this.select('')
    }

    /**
     * @param {any} THREE Three.js namespace.
     * @param {object} scene Only the copper of the selected net.
     */
    async #build(THREE, scene) {
        this.#pending = true
        const worker = (this.#worker ??= new PcbScene3dGeometryWorkerClient(
            this.#workerOptions
        ))
        let group
        try {
            group = await worker.build(THREE, 'copper', scene)
        } catch (error) {
            if (worker === this.#worker) {
                this.#pending = false
                console.warn('Cannot build selected copper.', error)
            }
            return
        }
        if (worker !== this.#worker) {
            PcbScene3dGeometryTransfer.dispose(group)
            return
        }
        this.#pending = false
        if (!group.children.length) {
            PcbScene3dGeometryTransfer.dispose(group)
            return
        }
        this.#pass = new PcbScene3dNetHighlightPass(THREE, group, this.#redraw)
        this.#redraw()
    }
}
