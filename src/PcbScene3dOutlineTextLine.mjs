/** Scripts whose letters keep their width beside any other letter. */
const SEPARATE_LETTERS =
    /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Common}\p{Script=Inherited}]+$/u
/** A letter together with the marks above and below it. */
const LETTER = /\P{M}\p{M}*|\p{M}+/gu
/** Differences below this part of the width come from rounding. */
const ROUNDING = 0.0005

/**
 * Measures and writes single lines of outline texts.
 *
 * Boards count the letters of a text by their own widths. Browsers move pairs
 * such as `AV` closer together instead, which makes lines too narrow.
 */
export class PcbScene3dOutlineTextLine {
    /**
     * Widths of single letters by context and font. They end with the context,
     * because a font can be loaded between two drawings.
     * @type {WeakMap<object, Map<string, number>>}
     */
    static #widths = new WeakMap()

    /**
     * Lets a context keep pairs of letters apart. The setting of the font
     * comes first.
     * @param {CanvasRenderingContext2D} context Context that measures or writes.
     * @returns {void}
     */
    static keepPairsApart(context) {
        context.fontKerning = 'none'
    }

    /**
     * Resolves the width of a line as the sum of its letters. Letters that are
     * joined in writing are measured together.
     * @param {CanvasRenderingContext2D} context Context with the font of the line.
     * @param {string} line Characters.
     * @returns {number}
     */
    static width(context, line) {
        if (!SEPARATE_LETTERS.test(line)) {
            return Number(context.measureText(line).width)
        }

        return line
            .match(LETTER)
            .reduce(
                (width, letter) =>
                    width +
                    PcbScene3dOutlineTextLine.#letterWidth(context, letter),
                0
            )
    }

    /**
     * Writes a line in its width. Browsers that move pairs of letters together
     * all the same, or that replace them by a single sign, write it narrower
     * and are corrected here.
     * @param {CanvasRenderingContext2D} context Context with the font of the line.
     * @param {string} line Characters.
     * @param {number} x Start of the line.
     * @param {number} y Baseline.
     * @param {number} width Width of the line.
     * @returns {void}
     */
    static write(context, line, x, y, width) {
        const written = Number(context.measureText(line).width)
        const stretch = written > 0 && width > 0 ? width / written : 1
        if (Math.abs(stretch - 1) < ROUNDING) {
            context.fillText(line, x, y)
            return
        }
        context.save?.()
        context.translate?.(x, y)
        context.scale?.(stretch, 1)
        context.fillText(line, 0, 0)
        context.restore?.()
    }

    /**
     * Measures one letter, once for each context and font.
     * @param {CanvasRenderingContext2D} context Context with the font.
     * @param {string} letter Letter with its marks.
     * @returns {number}
     */
    static #letterWidth(context, letter) {
        const widths = PcbScene3dOutlineTextLine.#widths
        if (!widths.has(context)) widths.set(context, new Map())
        const known = widths.get(context)
        const key = `${context.font}\0${letter}`
        if (!known.has(key)) {
            known.set(key, Number(context.measureText(letter).width))
        }

        return known.get(key)
    }
}
