/**
 * Moves the camera and its orbit target smoothly to another pose.
 */
export class PcbScene3dCameraGlide {
    /** Length of one glide in milliseconds. */
    static #DURATION = 280

    /** @type {any} */
    #camera

    /** @type {any} */
    #controls

    /** @type {{ from: PcbScene3dCameraPose, to: PcbScene3dCameraPose, startTime: number | null } | null} */
    #glide

    /** @type {number | null} */
    #pendingFrame

    /**
     * @typedef {{ position: { x: number, y: number, z: number }, target: { x: number, y: number, z: number } }} PcbScene3dCameraPose
     */

    /**
     * @param {any} camera Three.js camera.
     * @param {any} controls OrbitControls-like instance.
     */
    constructor(camera, controls) {
        this.#camera = camera
        this.#controls = controls
        this.#glide = null
        this.#pendingFrame = null
    }

    /**
     * Returns the pose the view rests in, which is the end of a running glide.
     * @returns {PcbScene3dCameraPose}
     */
    get restingPose() {
        return this.#glide?.to || this.#currentPose()
    }

    /**
     * Starts a glide from the current view. Without animation frames, or when
     * the user asked for less motion, the view changes at once.
     * @param {PcbScene3dCameraPose} pose Pose to rest in.
     * @returns {void}
     */
    moveTo(pose) {
        this.cancel()
        this.#glide = { from: this.#currentPose(), to: pose, startTime: null }
        if (PcbScene3dCameraGlide.#canAnimate()) {
            this.#requestFrame()
            return
        }

        this.finish()
    }

    /**
     * Ends a running glide in its final pose.
     * @returns {void}
     */
    finish() {
        const pose = this.#glide?.to
        this.cancel()
        if (pose) {
            this.#apply(pose)
        }
    }

    /**
     * Stops a running glide where it is.
     * @returns {void}
     */
    cancel() {
        if (this.#pendingFrame !== null) {
            globalThis.window?.cancelAnimationFrame?.(this.#pendingFrame)
        }
        this.#pendingFrame = null
        this.#glide = null
    }

    /** @returns {void} */
    #requestFrame() {
        this.#pendingFrame = globalThis.window.requestAnimationFrame((time) =>
            this.#advance(Number(time))
        )
    }

    /**
     * Shows the view of one animation frame.
     * @param {number} time Frame time in milliseconds.
     * @returns {void}
     */
    #advance(time) {
        this.#pendingFrame = null
        if (!this.#glide) {
            return
        }

        this.#glide.startTime ??= time
        const progress =
            (time - this.#glide.startTime) / PcbScene3dCameraGlide.#DURATION
        if (!(progress < 1)) {
            this.finish()
            return
        }

        const { from, to } = this.#glide
        const share = 1 - (1 - Math.max(progress, 0)) ** 3
        this.#apply({
            position: PcbScene3dCameraGlide.#between(
                from.position,
                to.position,
                share
            ),
            target: PcbScene3dCameraGlide.#between(
                from.target,
                to.target,
                share
            )
        })
        this.#requestFrame()
    }

    /**
     * Applies one pose. The controls report the change, which renders it.
     * @param {PcbScene3dCameraPose} pose Camera pose.
     * @returns {void}
     */
    #apply({ position, target }) {
        this.#camera.position.set(position.x, position.y, position.z)
        this.#controls.target.set(target.x, target.y, target.z)
        this.#controls.update?.()
    }

    /** @returns {PcbScene3dCameraPose} */
    #currentPose() {
        const { position } = this.#camera
        const { target } = this.#controls
        return {
            position: { x: position.x, y: position.y, z: position.z },
            target: { x: target.x, y: target.y, z: target.z }
        }
    }

    /**
     * Checks for animation frames and the reduced motion setting.
     * @returns {boolean}
     */
    static #canAnimate() {
        const host = globalThis.window
        return (
            typeof host?.requestAnimationFrame === 'function' &&
            !host.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
        )
    }

    /**
     * Resolves a point on the straight line between two points.
     * @param {{ x: number, y: number, z: number }} from Start point.
     * @param {{ x: number, y: number, z: number }} to End point.
     * @param {number} share Covered share of the way.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #between(from, to, share) {
        return {
            x: from.x + (to.x - from.x) * share,
            y: from.y + (to.y - from.y) * share,
            z: from.z + (to.z - from.z) * share
        }
    }
}
