/** Elements without an end tag. */
const VOID_TAGS = new Set(['input', 'br'])

/** Characters behind the escaped ones in rendered markup. */
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"' }

/**
 * Text inside a markup tree.
 */
class MarkupText {
    /**
     * @param {string} text Unescaped text.
     */
    constructor(text) {
        this.nodeType = 3
        this.textContent = text
    }
}

/**
 * Element of a small markup tree with the parts of the DOM that the scene
 * controller uses. It reads the real shell and inspector markup in tests.
 */
export class MarkupElement {
    /** @type {Map<string, string>} */
    #attributes

    /**
     * @param {string} tagName Tag name.
     * @param {Record<string, string>} [attributes] Attribute values.
     */
    constructor(tagName, attributes = {}) {
        this.nodeType = 1
        this.tagName = tagName
        this.#attributes = new Map(Object.entries(attributes))
        this.childNodes = []
        this.classList = { add: () => {}, remove: () => {} }
        this.checked = this.#attributes.has('checked')
        this.listeners = []
    }

    /**
     * Reads one markup string into a tree.
     * @param {string} markup Markup with one outer element.
     * @returns {MarkupElement}
     */
    static parse(markup) {
        const host = new MarkupElement('host')
        host.innerHTML = markup
        return host.childNodes[0]
    }

    /** @param {string} markup Markup of the new content. */
    set innerHTML(markup) {
        this.childNodes = []
        const open = [this]
        const tokens = String(markup).matchAll(
            /<\/(?<end>\w+)>|<(?<start>\w+)(?<attributes>(?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>|(?<text>[^<]+)/gu
        )
        for (const { groups } of tokens) {
            if (groups.end) {
                open.pop()
            } else if (groups.start) {
                const element = new MarkupElement(
                    groups.start,
                    MarkupElement.#readAttributes(groups.attributes)
                )
                open.at(-1).childNodes.push(element)
                if (!VOID_TAGS.has(groups.start)) open.push(element)
            } else {
                open.at(-1).childNodes.push(
                    new MarkupText(MarkupElement.#unescape(groups.text))
                )
            }
        }
    }

    /** @returns {string} */
    get textContent() {
        return this.childNodes.map((node) => node.textContent).join('')
    }

    /** @param {string} text New content. */
    set textContent(text) {
        this.childNodes = [new MarkupText(text)]
    }

    /**
     * @param {string} name Attribute name.
     * @returns {string | null}
     */
    getAttribute(name) {
        return this.#attributes.get(name) ?? null
    }

    /**
     * @param {string} name Attribute name.
     * @param {string} value Attribute value.
     * @returns {void}
     */
    setAttribute(name, value) {
        this.#attributes.set(name, String(value))
    }

    /**
     * @param {string} name Attribute name.
     * @returns {void}
     */
    removeAttribute(name) {
        this.#attributes.delete(name)
    }

    /**
     * @param {string} type Event type.
     * @param {(event: any) => void} listener Event listener.
     * @returns {void}
     */
    addEventListener(type, listener) {
        this.listeners.push({ type, listener })
    }

    /** @returns {void} */
    removeEventListener() {}

    /**
     * Calls the listeners of one event type and waits for them.
     * @param {string} type Event type.
     * @returns {Promise<void>}
     */
    async dispatch(type) {
        for (const entry of this.listeners) {
            if (entry.type === type) await entry.listener({ target: this })
        }
    }

    /**
     * @param {string} selector Class, attribute, or attribute value selector.
     * @returns {MarkupElement | null}
     */
    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null
    }

    /**
     * @param {string} selector Class, attribute, or attribute value selector.
     * @returns {MarkupElement[]}
     */
    querySelectorAll(selector) {
        return this.childNodes
            .filter((node) => node.nodeType === 1)
            .flatMap((node) => [
                ...(node.#matches(selector) ? [node] : []),
                ...node.querySelectorAll(selector)
            ])
    }

    /**
     * Lists every text and the attributes that hold texts in document order.
     * @returns {string[]}
     */
    readTexts() {
        const names = ['title', 'aria-label']
            .filter((name) => this.#attributes.has(name))
            .map((name) => name + '=' + this.getAttribute(name))
        return [
            ...names,
            ...this.childNodes.flatMap((node) =>
                node.nodeType === 1 ? node.readTexts() : [node.textContent]
            )
        ]
    }

    /**
     * @param {string} selector Selector.
     * @returns {boolean}
     */
    #matches(selector) {
        if (selector.startsWith('.')) {
            const classes = (this.getAttribute('class') || '').split(' ')
            return classes.includes(selector.slice(1))
        }
        const { name, value } =
            /^\[(?<name>[\w-]+)(?:="(?<value>[^"]*)")?\]$/u.exec(
                selector
            ).groups
        return value === undefined
            ? this.#attributes.has(name)
            : this.getAttribute(name) === value
    }

    /**
     * @param {string} markup Attributes of one start tag.
     * @returns {Record<string, string>}
     */
    static #readAttributes(markup) {
        return Object.fromEntries(
            [...markup.matchAll(/([\w-]+)(?:="([^"]*)")?/gu)].map(
                ([, name, value = '']) => [name, MarkupElement.#unescape(value)]
            )
        )
    }

    /**
     * @param {string} text Escaped text.
     * @returns {string}
     */
    static #unescape(text) {
        return text.replace(
            /&(amp|lt|gt|quot);/gu,
            (_entity, name) => ENTITIES[name]
        )
    }
}
