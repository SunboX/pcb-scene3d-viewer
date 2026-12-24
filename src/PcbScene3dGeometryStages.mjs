/** Stages that are generated from the board data, in their order. */
const KINDS = ['board', 'copper']

/**
 * Generated geometry of one view. A worker computes the stages while the view
 * is still being set up, and each one creates its materials in its own turn.
 * Without a worker the page builds a stage once the view asks for it.
 */
export class PcbScene3dGeometryStages {
    /** @type {{ isRunning: boolean, build: Function }} */
    #client

    /** @type {object} */
    #sceneDescription

    /** @type {{ observer: (stage: string) => ((row: object) => void) | undefined }} */
    #progress

    /** @type {Map<string, { turn: Promise<any>, allow: (THREE: any) => void }>} */
    #turns = new Map()

    /** @type {Map<string, Promise<any>>} */
    #geometries = new Map()

    /**
     * Sends the board to the worker, and the copper right behind it.
     * @param {{ isRunning: boolean, build: Function }} client Geometry client.
     * @param {object} sceneDescription Normalized scene description.
     * @param {{ observer: (stage: string) => ((row: object) => void) | undefined }} progress Progress of the view.
     */
    constructor(client, sceneDescription, progress) {
        this.#client = client
        this.#sceneDescription = sceneDescription
        this.#progress = progress
        for (const kind of KINDS) {
            let allow = () => {}
            const turn = new Promise((resolve) => (allow = resolve))
            this.#turns.set(kind, { turn, allow })
        }
        this.#start('board')
        if (this.#client.isRunning) this.#start('copper')
    }

    /**
     * Tells whether a stage is computed already.
     * @param {'board' | 'copper'} kind Stage.
     * @returns {boolean}
     */
    isStarted(kind) {
        return this.#geometries.has(kind)
    }

    /**
     * Lets a stage create its materials from now on. Where depths are the same,
     * materials that were created later are drawn later.
     * @param {'board' | 'copper'} kind Stage.
     * @param {any} THREE Runtime Three.js namespace.
     * @returns {void}
     */
    allow(kind, THREE) {
        this.#turns.get(kind).allow(THREE)
    }

    /**
     * Returns the geometry of a stage, once it is there and allowed.
     * @param {'board' | 'copper'} kind Stage.
     * @returns {Promise<any>}
     */
    get(kind) {
        if (!this.isStarted(kind)) this.#start(kind)
        return this.#geometries.get(kind)
    }

    /**
     * Requests a stage. Whoever gets its geometry learns about a failure.
     * @param {'board' | 'copper'} kind Stage.
     * @returns {void}
     */
    #start(kind) {
        const geometry = this.#client.build(
            this.#turns.get(kind).turn,
            kind,
            this.#sceneDescription,
            this.#progress.observer(kind)
        )
        geometry.catch(() => {})
        this.#geometries.set(kind, geometry)
    }
}
