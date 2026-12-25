import { PcbScene3dRuntimeHelpers } from './PcbScene3dRuntimeHelpers.mjs'

/**
 * Splits long work on the main thread into shares of a frame. Between them,
 * input and a frame that is due get their turn. The work never waits for the
 * next frame: a busy browser shows only some of them and a hidden page none,
 * so the waiting would take many times longer than the work itself.
 */
export class PcbScene3dFrameBudget {
    static #SHARE_MS = 10

    #scope
    #startedAt

    /**
     * Starts the first share.
     * @param {typeof globalThis} [scope] Global object with a clock and message channels.
     */
    constructor(scope = globalThis) {
        this.#scope = scope
        this.#startedAt = this.#now()
    }

    /**
     * Lets other tasks run when the share is used up.
     * @returns {Promise<void>}
     */
    async pause() {
        if (this.#now() - this.#startedAt < PcbScene3dFrameBudget.#SHARE_MS) {
            return
        }

        await PcbScene3dRuntimeHelpers.yieldToOtherTasks(this.#scope)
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
