import { PcbScene3dRenderScheduler } from './PcbScene3dRenderScheduler.mjs'
import { PcbScene3dRuntimeHelpers } from './PcbScene3dRuntimeHelpers.mjs'

/**
 * Selects components by click and marks the canvas while a click would hit one.
 */
export class PcbScene3dComponentPointer {
    /** Canvas class that shows the pointing hand instead of the grab hand. */
    static HOVER_CLASS = 'is-over-component'

    /** Pointer travel in pixels up to which a press counts as a click. */
    static #CLICK_TRAVEL = 4

    /** @type {any} */
    #domElement

    /** @type {(position: { x: number, y: number }) => any | null} */
    #pick

    /** @type {(selection: any | null) => void} */
    #select

    /** @type {{ type: string, listener: (event: any) => void }[]} */
    #listeners

    /** @type {{ x: number, y: number } | null} */
    #pressPosition

    /** @type {{ x: number, y: number } | null} */
    #hoverPosition

    /** @type {PcbScene3dRenderScheduler} */
    #hoverScheduler

    /**
     * @param {any} domElement Canvas element.
     * @param {{ pick: (position: { x: number, y: number }) => any | null, select: (selection: any | null) => void }} actions Component lookup and click callback.
     */
    constructor(domElement, { pick, select }) {
        this.#domElement = domElement
        this.#pick = pick
        this.#select = select
        this.#listeners = []
        this.#pressPosition = null
        this.#hoverPosition = null
        this.#hoverScheduler = new PcbScene3dRenderScheduler(() =>
            this.#updateHover()
        )
        this.#listen('pointerdown', (event) => this.#handleDown(event))
        this.#listen('pointermove', (event) => this.#trackHover(event))
        this.#listen('pointerup', (event) => this.#handleUp(event))
        this.#listen('pointerleave', () => this.#endHover())
        this.#listen('pointercancel', () => {
            this.#pressPosition = null
            this.#endHover()
        })
    }

    /**
     * Looks again what lies under a resting pointer, after the view changed.
     * @returns {void}
     */
    refresh() {
        if (this.#hoverPosition) {
            this.#hoverScheduler.schedule()
        }
    }

    /** @returns {void} */
    dispose() {
        this.#endHover()
        this.#listeners.forEach(({ type, listener }) =>
            this.#domElement.removeEventListener?.(type, listener)
        )
        this.#listeners = []
        this.#pressPosition = null
    }

    /**
     * Adds one canvas listener for cleanup.
     * @param {string} type Event type.
     * @param {(event: any) => void} listener Event listener.
     * @returns {void}
     */
    #listen(type, listener) {
        this.#domElement.addEventListener?.(type, listener)
        this.#listeners.push({ type, listener })
    }

    /**
     * Starts a possible click, and ends hovering because the view may move now.
     * @param {any} event Pointer event.
     * @returns {void}
     */
    #handleDown(event) {
        this.#endHover()
        if (Number(event?.button) === 0) {
            this.#pressPosition = PcbScene3dComponentPointer.#position(event)
        }
    }

    /**
     * Selects after a click, not after a drag.
     * @param {any} event Pointer event.
     * @returns {void}
     */
    #handleUp(event) {
        if (Number(event?.button) === 0) {
            const position = PcbScene3dComponentPointer.#position(event)
            const isClick =
                this.#pressPosition &&
                PcbScene3dRuntimeHelpers.pointerTravel(
                    this.#pressPosition,
                    position
                ) <= PcbScene3dComponentPointer.#CLICK_TRAVEL
            this.#pressPosition = null
            if (isClick) {
                this.#select(this.#pick(position))
            }
        }
        this.#trackHover(event)
    }

    /**
     * Follows the pointer while no button is held. A finger does not hover.
     * @param {any} event Pointer event.
     * @returns {void}
     */
    #trackHover(event) {
        if (event?.pointerType === 'touch' || Number(event?.buttons || 0)) {
            this.#endHover()
            return
        }

        this.#hoverPosition = PcbScene3dComponentPointer.#position(event)
        this.#hoverScheduler.schedule()
    }

    /** @returns {void} */
    #updateHover() {
        this.#setHovering(
            Boolean(this.#hoverPosition && this.#pick(this.#hoverPosition))
        )
    }

    /** @returns {void} */
    #endHover() {
        this.#hoverPosition = null
        this.#hoverScheduler.cancel()
        this.#setHovering(false)
    }

    /**
     * @param {boolean} hovering Whether a click would hit a component.
     * @returns {void}
     */
    #setHovering(hovering) {
        this.#domElement.classList?.toggle(
            PcbScene3dComponentPointer.HOVER_CLASS,
            hovering
        )
    }

    /**
     * Reads the client position of one pointer event.
     * @param {any} event Pointer event.
     * @returns {{ x: number, y: number }}
     */
    static #position(event) {
        return {
            x: Number(event?.clientX || 0),
            y: Number(event?.clientY || 0)
        }
    }
}
