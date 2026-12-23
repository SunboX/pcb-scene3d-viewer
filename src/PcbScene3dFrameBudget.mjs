import { PcbScene3dRuntimeHelpers } from './PcbScene3dRuntimeHelpers.mjs'

/**
 * Lets long work on the main thread pause for the next frame, but only after
 * it has used up its share of the current one. Waiting for a frame after every
 * small step would take many times longer than the work itself.
 */
export class PcbScene3dFrameBudget {
    static #SHARE_MS = 10

    #scope
    #startedAt

    /**
     * Starts the first share.
     * @param {typeof globalThis} [scope] Global object with a clock and a frame scheduler.
     */
    constructor(scope = globalThis) {
        this.#scope = scope
        this.#startedAt = this.#now()
    }

    /**
     * Waits for the next frame when the share is used up.
     * @returns {Promise<void>}
     */
    async pause() {
        if (this.#now() - this.#startedAt < PcbScene3dFrameBudget.#SHARE_MS) {
            return
        }

        await PcbScene3dRuntimeHelpers.yieldToNextFrame(this.#scope)
        this.#startedAt = this.#now()
    }

    /**
     * Reads the clock.
     * @returns {number} Milliseconds.
     */
    #now() {
        return (this.#scope.performance ?? Date).now()
    }
}
