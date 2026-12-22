const NUMBER_PATTERN = /^[-+]?(?:\d|\.\d)/u
const NUMBERS_PATTERN = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/gu
const COMMENT_PATTERN = /#[^\n\r]*/gu
const SPACE_PATTERN = /(?:[\s,]+|#[^\n\r]*)*/uy
const TOKEN_PATTERN = /"((?:[^"\\]|\\[\s\S])*)"|([[\]{}])|([^\s,"[\]{}#]+)/uy

/**
 * @typedef {object} VrmlNode
 * @property {string} type Node type, such as `Transform`.
 * @property {Map<string, unknown[]>} fields Values of every field, always as a list.
 */

/**
 * Reads the nodes of a VRML 2.0 file. Every field value becomes a list of
 * numbers, words, texts or nodes, so that callers need no field types.
 */
export class PcbAssemblyVrmlReader {
    /** @type {string} */
    #text

    /** @type {number} */
    #offset = 0

    /** @type {{ kind: 'text' | 'mark' | 'word', value: string } | null} */
    #next = null

    /** @type {Map<string, VrmlNode>} */
    #definitions = new Map()

    /**
     * @param {string} text VRML source.
     */
    constructor(text) {
        this.#text = String(text || '')
        this.#advance()
    }

    /**
     * Reads all nodes on the top level of a file.
     * @param {string} text VRML source.
     * @returns {VrmlNode[]}
     */
    static read(text) {
        const reader = new PcbAssemblyVrmlReader(text)
        const nodes = []

        while (reader.#next) {
            const value = reader.#readValue()
            if (value?.fields) nodes.push(value)
        }

        return nodes
    }

    /**
     * Moves to the next token.
     * @returns {{ kind: 'text' | 'mark' | 'word', value: string } | null} The token that was current before.
     */
    #advance() {
        const current = this.#next
        SPACE_PATTERN.lastIndex = this.#offset
        SPACE_PATTERN.exec(this.#text)
        TOKEN_PATTERN.lastIndex = SPACE_PATTERN.lastIndex
        const match = TOKEN_PATTERN.exec(this.#text)

        if (!match) {
            this.#next = null
            this.#offset = this.#text.length
            return current
        }

        this.#offset = TOKEN_PATTERN.lastIndex
        this.#next =
            match[3] !== undefined
                ? { kind: 'word', value: match[3] }
                : match[2] !== undefined
                  ? { kind: 'mark', value: match[2] }
                  : { kind: 'text', value: match[1] }
        return current
    }

    /**
     * Returns whether the next token is one given mark.
     * @param {string} mark Bracket.
     * @returns {boolean}
     */
    #isMark(mark) {
        return this.#next?.kind === 'mark' && this.#next.value === mark
    }

    /**
     * Reads one number, word, text or node.
     * @returns {number | string | VrmlNode | null}
     */
    #readValue() {
        const token = this.#advance()
        if (token.kind !== 'word')
            return token.kind === 'text' ? token.value : null

        if (token.value === 'DEF') {
            const name = this.#advance()?.value || ''
            const value = this.#next ? this.#readValue() : null
            if (value?.fields) this.#definitions.set(name, value)
            return value
        }
        if (token.value === 'USE') {
            return this.#definitions.get(this.#advance()?.value || '') || null
        }
        if (this.#isMark('{')) return this.#readNode(token.value)

        return NUMBER_PATTERN.test(token.value)
            ? Number(token.value)
            : token.value
    }

    /**
     * Reads the fields of one node, starting at its opening bracket.
     * @param {string} type Node type.
     * @returns {VrmlNode}
     */
    #readNode(type) {
        const fields = new Map()
        this.#advance()

        while (this.#next && !this.#isMark('}')) {
            const name = this.#advance()
            if (name.kind !== 'word') continue
            fields.set(name.value, this.#readField())
        }
        this.#advance()

        return { type, fields }
    }

    /**
     * Reads the value of one field.
     * @returns {unknown[]}
     */
    #readField() {
        if (this.#isMark('[')) return this.#readList()
        if (!this.#next || this.#isMark('}')) return []

        const values = [this.#readValue()]
        while (
            typeof values[0] === 'number' &&
            this.#next?.kind === 'word' &&
            NUMBER_PATTERN.test(this.#next.value)
        ) {
            values.push(Number(this.#advance().value))
        }
        return values
    }

    /**
     * Reads one list, starting at its opening bracket.
     * @returns {unknown[]}
     */
    #readList() {
        const start = this.#offset
        this.#advance()
        if (
            this.#next?.kind === 'word' &&
            NUMBER_PATTERN.test(this.#next.value)
        )
            return this.#readNumberList(start)

        const values = []
        while (this.#next && !this.#isMark(']')) {
            values.push(this.#readValue())
        }
        this.#advance()
        return values
    }

    /**
     * Reads one list of numbers at once. Most of a model file is made of them.
     * @param {number} start Offset behind the opening bracket.
     * @returns {number[]}
     */
    #readNumberList(start) {
        const end = this.#text.indexOf(']', start)
        const source = this.#text
            .slice(start, end < 0 ? this.#text.length : end)
            .replace(COMMENT_PATTERN, '')

        this.#offset = end < 0 ? this.#text.length : end + 1
        this.#advance()
        return (source.match(NUMBERS_PATTERN) || []).map(Number)
    }
}
