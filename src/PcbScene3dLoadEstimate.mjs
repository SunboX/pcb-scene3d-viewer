import { PcbScene3dCopperLayerFilter } from './PcbScene3dCopperLayerFilter.mjs'
import { PcbScene3dModelLoadCost } from './PcbScene3dModelLoadCost.mjs'
import { PcbScene3dModelPlacements } from './PcbScene3dModelPlacements.mjs'

/** Batch of a part whose records take no time worth mentioning. */
const PADS = 'pads'

/** Parts of a 3D view in the order in which the view waits for them. */
const PARTS = ['board', 'artwork', 'copper', 'models']

/**
 * Estimates which share of the loading time of a 3D view is over. Every part
 * counts with the milliseconds that it takes on a typical computer. Records
 * alone say little: the last of 66 models can take longer than everything
 * before it, including thousands of lines and pads. The constants were
 * measured with fourteen boards. They count only the time in which the view
 * waits for a part, since workers build the parts at the same time. Pads are
 * no part of them: equal pads share one shape, so even thousands take hardly
 * any time beside the lines and areas of the copper.
 */
export class PcbScene3dLoadEstimate {
    static #FIXED_MS = { board: 50, artwork: 35, copper: 10 }
    static #MS_PER_RECORD = { board: 0.08, artwork: 0.0125, copper: 0.025 }

    /** @type {Record<string, number>} */
    #records

    /** @type {Record<string, number>} */
    #durations = {}

    /** @type {Record<string, number>} */
    #shares = { board: 0, artwork: 0, copper: 0, models: 0 }

    /** @type {Record<string, number>} */
    #completedRecords = { board: 0, artwork: 0, copper: 0 }

    /** @type {Map<string, number>} Completed records of the current batches. */
    #batches = new Map()

    /**
     * Estimates the duration of all parts.
     * @param {object | null | undefined} scene Normalized scene.
     * @param {object} [modelLoaderOptions] Model loading policy.
     */
    constructor(scene, modelLoaderOptions = {}) {
        this.#records = PcbScene3dLoadEstimate.#countRecords(
            scene?.detail || {}
        )
        for (const [part, count] of Object.entries(this.#records)) {
            this.#durations[part] =
                PcbScene3dLoadEstimate.#FIXED_MS[part] +
                PcbScene3dLoadEstimate.#MS_PER_RECORD[part] * count
        }
        this.#durations.models = PcbScene3dModelLoadCost.ofPlacements(
            scene?.boardAssemblyModel
                ? [{ externalModel: scene.boardAssemblyModel }]
                : PcbScene3dModelPlacements.resolve(scene),
            modelLoaderOptions
        ).reduce((sum, duration) => sum + duration, 0)
    }

    /**
     * Returns the share of the loading time that is over, from 0 to 1. It never
     * decreases.
     * @returns {number}
     */
    get value() {
        let elapsed = 0
        let duration = 0
        for (const part of PARTS) {
            elapsed += this.#durations[part] * this.#shares[part]
            duration += this.#durations[part]
        }
        return elapsed / duration
    }

    /**
     * Starts the part that the view waits for. All parts before it are ready.
     * @param {string} stage Part, or `complete` at the end.
     * @returns {void}
     */
    start(stage) {
        const ready =
            stage === 'complete'
                ? PARTS
                : PARTS.slice(0, Math.max(0, PARTS.indexOf(stage)))
        for (const part of ready) this.#shares[part] = 1
    }

    /**
     * Counts the finished records of a part. It consists of several batches,
     * and the two faces of a board use the same names for them.
     * @param {string} part Part of the view.
     * @param {{ stage: string, completed: number }} batch Progress of a batch.
     * @returns {void}
     */
    countRecords(part, { stage, completed }) {
        if (stage === PADS) return

        const batch = part + '/' + stage
        const previous = this.#batches.get(batch) || 0
        this.#batches.set(batch, completed)
        this.#completedRecords[part] += Math.max(0, completed - previous)
        this.#raise(
            part,
            this.#completedRecords[part] / Math.max(1, this.#records[part])
        )
    }

    /**
     * Takes over the finished share of the models.
     * @param {number} share Share of their loading time from 0 to 1.
     * @returns {void}
     */
    countModels(share) {
        this.#raise('models', share)
    }

    /**
     * Raises the finished share of a part.
     * @param {string} part Part of the view.
     * @param {number} share Share from 0 to 1.
     * @returns {void}
     */
    #raise(part, share) {
        this.#shares[part] = Math.max(this.#shares[part], Math.min(1, share))
    }

    /**
     * Counts the records of the parts that are built from the board data.
     * @param {Record<string, any>} detail Detail of the scene.
     * @returns {{ board: number, artwork: number, copper: number }}
     */
    static #countRecords(detail) {
        const { tracks, arcs, fills, polygons, pads, vias } = detail
        const count = (...lists) =>
            lists.reduce((sum, list) => sum + (list?.length || 0), 0)
        const counts = {
            board: count(
                vias,
                pads?.filter((pad) => pad.holeDiameter > 0)
            ),
            artwork: 0,
            copper: 0
        }

        for (const side of ['top', 'bottom']) {
            for (const layer of [detail.silkscreen, detail.paste]) {
                const drawn = layer?.[side]
                counts.artwork += count(
                    drawn?.tracks,
                    drawn?.arcs,
                    drawn?.fills,
                    drawn?.texts
                )
            }
            // Copper of inner layers is not visible.
            counts.copper += count(
                PcbScene3dCopperLayerFilter.tracks(tracks, side),
                PcbScene3dCopperLayerFilter.arcs(arcs, side),
                PcbScene3dCopperLayerFilter.fills(fills, side),
                PcbScene3dCopperLayerFilter.fills(polygons, side)
            )
        }
        return counts
    }
}
