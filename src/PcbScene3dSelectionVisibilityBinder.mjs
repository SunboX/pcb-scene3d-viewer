import { PcbScene3dReplacedControl } from './PcbScene3dReplacedControl.mjs'

/**
 * Binds component and model visibility toggles in the inspector.
 */
export class PcbScene3dSelectionVisibilityBinder {
    /** @type {HTMLElement | null} */
    #selectionNode

    /** @type {{ node: EventTarget, type: string, listener: (event: any) => void } | null} */
    #listenerRecord

    /** @type {() => string} */
    #resolveDesignator

    /** @type {(designator: string) => boolean} */
    #resolveHidden

    /** @type {(designator: string, hidden: boolean) => void} */
    #setHidden

    /** @type {(key: string) => { index: number, hidden: boolean }[] | undefined} */
    #resolveModels

    /** @type {(key: string, index: number, hidden: boolean) => void} */
    #setModelHidden

    /** @type {(designator: string, sourceType: string) => void} */
    #refreshSelection

    /**
     * @param {{ resolveDesignator: () => string, resolveHidden: (designator: string) => boolean, setHidden: (designator: string, hidden: boolean) => void, resolveModels?: (key: string) => { index: number, hidden: boolean }[] | undefined, setModelHidden?: (key: string, index: number, hidden: boolean) => void, refreshSelection: (designator: string, sourceType: string) => void }} options Binder callbacks.
     */
    constructor(options) {
        this.#selectionNode = null
        this.#listenerRecord = null
        this.#resolveDesignator = options.resolveDesignator
        this.#resolveHidden = options.resolveHidden
        this.#setHidden = options.setHidden
        this.#resolveModels = options.resolveModels
        this.#setModelHidden = options.setModelHidden
        this.#refreshSelection = options.refreshSelection
    }

    /**
     * Binds delegated visibility toggles in the selection inspector.
     * @param {HTMLElement | null} selectionNode Inspector node.
     * @returns {void}
     */
    bindSelectionNode(selectionNode) {
        this.dispose()
        this.#selectionNode =
            selectionNode && typeof selectionNode === 'object'
                ? selectionNode
                : null
        if (!this.#selectionNode) {
            return
        }

        const listener = (event) => this.#handleClick(event)
        this.#selectionNode.addEventListener?.('click', listener)
        this.#listenerRecord = {
            node: this.#selectionNode,
            type: 'click',
            listener
        }
    }

    /**
     * Removes the active delegated click listener.
     * @returns {void}
     */
    dispose() {
        if (this.#listenerRecord) {
            const { node, type, listener } = this.#listenerRecord
            node.removeEventListener?.(type, listener)
        }
        this.#listenerRecord = null
        this.#selectionNode = null
    }

    /**
     * Handles one delegated visibility-button click.
     * @param {any} event DOM event.
     * @returns {void}
     */
    #handleClick(event) {
        const button =
            PcbScene3dSelectionVisibilityBinder.#closestVisibilityButton(
                event?.target
            )
        if (!button) {
            return
        }

        event?.preventDefault?.()
        const designator = String(
            button?.getAttribute?.('data-scene-3d-component-visibility') ||
                this.#resolveDesignator() ||
                ''
        ).trim()
        if (!designator) {
            return
        }

        const index = button.getAttribute('data-scene-3d-model-visibility')
        const model =
            index == null
                ? null
                : this.#resolveModels?.(designator)?.find(
                      (entry) => String(entry.index) === index
                  )
        // A stale model control must never fall back to hiding the component.
        if (index != null && !model) return

        const selector = model
            ? '[data-scene-3d-model-visibility="' + model.index + '"]'
            : '[data-scene-3d-component-visibility]'
        const source =
            button.getAttribute('data-scene-3d-component-source') || ''
        PcbScene3dReplacedControl.use({
            control: button,
            container: event.currentTarget,
            selector,
            action: () => {
                if (model)
                    this.#setModelHidden?.(
                        designator,
                        model.index,
                        !model.hidden
                    )
                else
                    this.#setHidden(
                        designator,
                        !this.#resolveHidden(designator)
                    )
                this.#refreshSelection(designator, source)
            }
        })
    }

    /**
     * Finds a visibility button from an event target.
     * @param {any} target Event target.
     * @returns {any | null}
     */
    static #closestVisibilityButton(target) {
        for (const attribute of [
            'data-scene-3d-model-visibility',
            'data-scene-3d-component-visibility'
        ]) {
            const button = target?.closest?.('[' + attribute + ']')
            if (button) return button
            if (target?.getAttribute?.(attribute) != null) return target
        }
        return null
    }
}
