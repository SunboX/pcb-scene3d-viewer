import { PcbScene3dModelLoadCost } from './PcbScene3dModelLoadCost.mjs'

/**
 * Follows the models of a scene while they load one after another.
 */
export class PcbScene3dModelLoadProgress {
    #report

    /** @type {number[]} Estimated time of each placement. */
    #durations

    #duration
    #completed = 0

    /** Estimated time of the placements that are ready. */
    #elapsed = 0

    /** File name of the current model. */
    #model = ''

    /**
     * Reports that the first model is about to load.
     * @param {object[]} placements External model placements in the order in which they load.
     * @param {((completed: number, total: number, details: { share: number, model?: string }) => void) | undefined} report Progress observer.
     * @param {object} [options] Model loading policy.
     */
    constructor(placements, report, options = {}) {
        this.#report = report
        this.#durations = PcbScene3dModelLoadCost.ofPlacements(
            placements,
            options
        )
        this.#duration = this.#durations.reduce((sum, time) => sum + time, 0)
        this.#send(0)
    }

    /**
     * Starts the next placement.
     * @param {{ externalModel?: { name?: string, relativePath?: string } } | null | undefined} placement External model placement.
     * @returns {void}
     */
    begin(placement) {
        const model = placement?.externalModel
        const path = String(model?.name || model?.relativePath || '')
        this.#model = path.split(/[\\/]/).at(-1)
    }

    /**
     * Reports how much of the current model has been read.
     * @param {number} share Finished share from 0 to 1.
     * @returns {void}
     */
    read(share) {
        this.#send(share, this.#model)
    }

    /**
     * Counts the current placement, also when its model could not be loaded.
     * @returns {void}
     */
    finish() {
        this.#elapsed += this.#durations[this.#completed]
        this.#completed += 1
        this.#send(0)
    }

    /**
     * Calls the observer.
     * @param {number} readShare Finished share of the current model.
     * @param {string} [model] File name of a model that takes longer.
     * @returns {void}
     */
    #send(readShare, model = '') {
        const current = this.#durations[this.#completed] || 0
        const elapsed = this.#elapsed + current * readShare
        this.#report?.(this.#completed, this.#durations.length, {
            share: elapsed / this.#duration,
            ...(model && { model })
        })
    }
}
