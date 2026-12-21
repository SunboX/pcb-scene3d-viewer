import { PcbScene3dInteractionHints } from './PcbScene3dInteractionHints.mjs'
import { PcbScene3dTextBinding } from './PcbScene3dTextBinding.mjs'

/**
 * Shows one message or the interaction hint below the 3D view. It remembers how
 * the text was composed and can write it again in another language.
 */
export class PcbScene3dDiagnosticsPanel {
    /** @type {HTMLElement | null} */
    #node

    /** @type {(key: string) => string} */
    #translate

    /** @type {(() => string) | null} */
    #compose

    /**
     * @param {HTMLElement | null | undefined} node Message node of the shell.
     * @param {(key: string) => string} translate Translation lookup.
     */
    constructor(node, translate) {
        this.#node = node || null
        this.#translate = translate
        this.#compose = null
    }

    /**
     * Shows finished messages. Without a message the interaction hint appears.
     * @param {string[]} messages Finished messages.
     * @returns {void}
     */
    show(messages) {
        const text = (Array.isArray(messages) ? messages : [])
            .filter(Boolean)
            .join(' ')
        // The runtime hands over the hint as text, too.
        const isHint = !text || text === this.#composeHint()
        this.#setComposition(isHint ? () => this.#composeHint() : () => text)
    }

    /**
     * Shows one message by its key.
     * @param {string} key Message key.
     * @returns {void}
     */
    showMessage(key) {
        this.#setComposition(() => this.#translate(key))
    }

    /**
     * Shows a failure with the reason that the error names.
     * @param {string} key Message key of the failure.
     * @param {unknown} error Error or its message.
     * @returns {void}
     */
    showFailure(key, error) {
        const reason = String(error?.message || error || 'Unknown error.')
        this.#setComposition(() => this.#translate(key) + ' ' + reason)
    }

    /**
     * Shows the result of a model archive download.
     * @param {{ archiveName?: string, exportedCount: number, skippedCount: number }} result Archive name and entry counts.
     * @returns {void}
     */
    showArchiveResult({ archiveName, exportedCount, skippedCount }) {
        this.#setComposition(() => {
            const t = this.#translate
            const words = [
                t('scene3d.downloaded'),
                exportedCount,
                exportedCount === 1
                    ? t('scene3d.modelFile')
                    : t('scene3d.modelFiles'),
                t('scene3d.to'),
                String(archiveName || 'model archive') + '.'
            ]
            if (skippedCount > 0) {
                words.push(
                    t('scene3d.skipped'),
                    skippedCount,
                    t('scene3d.unresolved'),
                    (skippedCount === 1
                        ? t('scene3d.entry')
                        : t('scene3d.entries')) + '.'
                )
            }
            return words.join(' ')
        })
    }

    /**
     * Writes the current message again in the current language.
     * @returns {void}
     */
    refresh() {
        if (!this.#node || !this.#compose) return
        const text = this.#compose()
        // An unchanged text is not announced again by a screen reader.
        if (this.#node.textContent !== text) this.#node.textContent = text
    }

    /**
     * Lets go of the message node, later messages are dropped.
     * @returns {void}
     */
    dispose() {
        this.#node = null
        this.#compose = null
    }

    /**
     * Keeps how the message is composed and shows it.
     * @param {() => string} compose Composes the message in the current language.
     * @returns {void}
     */
    #setComposition(compose) {
        if (!this.#node) return
        this.#compose = compose
        // The first message takes the place of the text from the shell.
        PcbScene3dTextBinding.release(this.#node)
        this.refresh()
    }

    /**
     * Composes the interaction hint for the current pointer type.
     * @returns {string}
     */
    #composeHint() {
        return PcbScene3dInteractionHints.resolveDefaultMessage(
            globalThis.window,
            this.#translate
        )
    }
}
