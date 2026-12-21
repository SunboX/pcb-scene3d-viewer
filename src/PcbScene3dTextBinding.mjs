/** Attribute that names the message keys behind the texts of one element. */
const BINDING_ATTRIBUTE = 'data-scene-3d-i18n'

/** Binding target for the text of an element, all others are attributes. */
const TEXT_TARGET = 'text'

/** Node type of text nodes. */
const TEXT_NODE = 3

/**
 * Keeps the message keys of rendered texts in the markup, so that the texts can
 * be written again after the host has changed its language. A binding such as
 * `text:scene3d.top,title:scene3d.top` lists one target and key per text.
 */
export class PcbScene3dTextBinding {
    /**
     * Renders the binding attribute with a leading space.
     * @param {Record<string, string>} keys Message keys by target, `text` or an attribute name.
     * @returns {string}
     */
    static attribute(keys) {
        const entries = Object.entries(keys).map(
            ([target, key]) => target + ':' + key
        )
        return ' ' + BINDING_ATTRIBUTE + '="' + entries.join(',') + '"'
    }

    /**
     * Writes every bound text below one node again.
     * @param {ParentNode | null | undefined} rootNode Node that holds the bound elements.
     * @param {(key: string) => string} translate Translation lookup.
     * @returns {void}
     */
    static refresh(rootNode, translate) {
        const nodes =
            rootNode?.querySelectorAll?.('[' + BINDING_ATTRIBUTE + ']') || []

        nodes.forEach((node) => {
            const binding = node.getAttribute(BINDING_ATTRIBUTE) || ''
            for (const entry of binding.split(',')) {
                const [target, key] = entry
                    .split(':')
                    .map((part) => part.trim())
                if (!target || !key) continue

                const text = translate(key)
                if (target === TEXT_TARGET) {
                    PcbScene3dTextBinding.#setOwnText(node, text)
                } else if (node.getAttribute(target) !== text) {
                    node.setAttribute(target, text)
                }
            }
        })
    }

    /**
     * Ends the binding of an element whose content is written elsewhere now.
     * @param {Element | null | undefined} node Bound element.
     * @returns {void}
     */
    static release(node) {
        node?.removeAttribute?.(BINDING_ATTRIBUTE)
    }

    /**
     * Replaces the text of an element and keeps child elements such as the
     * checkbox of a label.
     * @param {Element} node Bound element.
     * @param {string} text New text.
     * @returns {void}
     */
    static #setOwnText(node, text) {
        const textNode = Array.from(node.childNodes || [])
            .filter(
                (child) =>
                    child.nodeType === TEXT_NODE && child.textContent.trim()
            )
            .at(-1)
        const target = textNode || node
        // An unchanged text is not announced again by a screen reader.
        if (target.textContent !== text) target.textContent = text
    }
}
