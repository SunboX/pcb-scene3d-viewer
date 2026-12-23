/**
 * Reports how far a 3D view has loaded. One stage at a time is the one that
 * the view waits for. Rows of stages that run beside it are marked, so that
 * they count without replacing the current message.
 */
export class PcbScene3dLoadProgress {
    #report
    #foreground = ''
    /** @type {object | null} */
    #modelRow = null

    /**
     * Creates a reporter.
     * @param {((row: object) => void) | undefined} report Progress observer.
     */
    constructor(report) {
        this.#report = report
    }

    /**
     * Starts the stage that the view waits for from now on.
     * @param {string} stage Stage.
     * @param {object} [details] Further fields of its first row.
     * @returns {void}
     */
    start(stage, details = {}) {
        this.#foreground = stage
        this.#report?.({ stage, ...details })
    }

    /**
     * Builds the observer of a stage, or nothing when nobody listens.
     * @param {string} stage Stage that the rows belong to.
     * @returns {((row: object) => void) | undefined}
     */
    observer(stage) {
        return this.#report && ((row) => this.#pass(stage, row))
    }

    /**
     * Reports the number of loaded models.
     * @param {number} completed Loaded models.
     * @param {number} total All models.
     * @returns {void}
     */
    countModels(completed, total) {
        this.#modelRow = { stage: 'models', completed, total }
        this.#pass('models', this.#modelRow)
    }

    /**
     * Makes the models the stage that the view waits for.
     * @returns {void}
     */
    waitForModels() {
        this.#foreground = 'models'
        if (this.#modelRow) this.#report?.(this.#modelRow)
    }

    /**
     * Passes a row on.
     * @param {string} stage Stage that the row belongs to.
     * @param {object} row Row.
     * @returns {void}
     */
    #pass(stage, row) {
        this.#report?.(
            stage === this.#foreground ? row : { ...row, background: true }
        )
    }
}
