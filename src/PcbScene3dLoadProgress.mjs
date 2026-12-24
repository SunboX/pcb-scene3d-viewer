import { PcbScene3dLoadEstimate } from './PcbScene3dLoadEstimate.mjs'

/**
 * Reports how far a 3D view has loaded. One stage at a time is the one that
 * the view waits for. Rows of stages that run beside it are marked, so that
 * they count without replacing the current message. Every row carries the
 * finished share of the whole view.
 */
export class PcbScene3dLoadProgress {
    #report
    #estimate
    #foreground = ''
    /** @type {object | null} */
    #modelRow = null

    /**
     * Creates a reporter.
     * @param {((row: object) => void) | undefined} report Progress observer.
     * @param {object | null} [sceneDescription] Normalized scene that loads.
     * @param {object} [modelLoaderOptions] Model loading policy.
     */
    constructor(report, sceneDescription = null, modelLoaderOptions = {}) {
        this.#report = report
        this.#estimate =
            report &&
            new PcbScene3dLoadEstimate(sceneDescription, modelLoaderOptions)
    }

    /**
     * Starts the stage that the view waits for from now on.
     * @param {string} stage Stage.
     * @returns {void}
     */
    start(stage) {
        this.#foreground = stage
        this.#estimate?.start(stage)
        this.#send({ stage })
    }

    /**
     * Builds the observer of a stage, or nothing when nobody listens.
     * @param {string} stage Stage that the rows belong to.
     * @returns {((row: object) => void) | undefined}
     */
    observer(stage) {
        return (
            this.#report &&
            ((row) => {
                this.#estimate.countRecords(stage, row)
                this.#pass(stage, row)
            })
        )
    }

    /**
     * Reports the number of loaded models.
     * @param {number} completed Loaded models.
     * @param {number} total All models.
     * @param {{ share?: number, model?: string }} [details] Finished share of
     * their loading time, and the file name of a model that is being read.
     * @returns {void}
     */
    countModels(completed, total, { share, model } = {}) {
        this.#estimate?.countModels(share ?? completed / Math.max(1, total))
        this.#modelRow = {
            stage: 'models',
            completed,
            total,
            ...(model && { model })
        }
        this.#pass('models', this.#modelRow)
    }

    /**
     * Makes the models the stage that the view waits for.
     * @returns {void}
     */
    waitForModels() {
        this.#foreground = 'models'
        this.#estimate?.start('models')
        if (this.#modelRow) this.#send(this.#modelRow)
    }

    /**
     * Passes a row on.
     * @param {string} stage Stage that the row belongs to.
     * @param {object} row Row.
     * @returns {void}
     */
    #pass(stage, row) {
        this.#send(
            stage === this.#foreground ? row : { ...row, background: true }
        )
    }

    /**
     * Adds the finished share of the whole view to a row and reports it.
     * @param {object} row Row.
     * @returns {void}
     */
    #send(row) {
        this.#report?.({ ...row, overall: this.#estimate.value })
    }
}
