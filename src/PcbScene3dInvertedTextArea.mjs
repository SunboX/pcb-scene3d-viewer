import { PcbScene3dOutlineTextAlignment } from './PcbScene3dOutlineTextAlignment.mjs'
import { PcbScene3dOutlineTextLine } from './PcbScene3dOutlineTextLine.mjs'

/** Lower left, counted by columns from the upper left corner. */
const DEFAULT_POINT = 3

/**
 * @typedef {object} PcbScene3dInvertedArea
 * Filled area of an inverted text. All places count from the place of the
 * text, to the right and down, before the text is mirrored and turned.
 * @property {number} x Left edge.
 * @property {number} y Upper edge.
 * @property {number} width Width in mils.
 * @property {number} height Height in mils.
 * @property {number} fontSize Size of the font em in mils.
 * @property {{ text: string, x: number, y: number, width?: number, advance?: number }[]} lines Lines that are cut out of the area: characters, start, and baseline. A line with a `width` starts with what is visible of its letters, and all of that is as wide as stated. A measured line has the `advance` of all its letters instead.
 */

/**
 * @typedef {object} PcbScene3dMeasuredLines
 * @property {string[]} lines Characters of the lines.
 * @property {number[]} lineWidths Width of each line.
 * @property {number} width Width of the widest line.
 * @property {number} height Height of all lines together.
 * @property {number} ascent Height of the first line above its baseline.
 * @property {number} lineHeight Distance of two baselines.
 */

/**
 * Resolves the filled area of an inverted text and writes the letters that are
 * cut out of it.
 */
export class PcbScene3dInvertedTextArea {
    /**
     * Resolves the area of a text. The scene states it as `invertedArea`,
     * because the source format decides how an area fits its letters. Without
     * it, the lines are measured.
     * @param {object} text Inverted text.
     * @param {number} fontSize Size of the font em in mils.
     * @param {number} margin Room around measured letters in mils.
     * @param {() => PcbScene3dMeasuredLines} measure Measures the lines.
     * @returns {PcbScene3dInvertedArea}
     */
    static resolve(text, fontSize, margin, measure) {
        const stated = PcbScene3dInvertedTextArea.#stated(text.invertedArea)
        if (stated) return stated

        const measured = measure()
        const { width, height, left, baseline, anchorX, anchorY, column } =
            PcbScene3dInvertedTextArea.#ownRectangle(text, measured) ??
            PcbScene3dInvertedTextArea.#surrounding(text, measured, margin)

        return {
            x: -anchorX,
            y: -anchorY,
            width,
            height,
            fontSize,
            lines: measured.lines.map((line, index) => ({
                text: line,
                x:
                    left -
                    anchorX +
                    ((measured.width - measured.lineWidths[index]) * column) /
                        2,
                y: baseline - anchorY + measured.lineHeight * index,
                advance: measured.lineWidths[index]
            }))
        }
    }

    /**
     * Writes the letters of an area.
     * @param {CanvasRenderingContext2D} context Picture whose origin is the upper left corner of the area.
     * @param {PcbScene3dInvertedArea} area Area with its lines.
     * @returns {void}
     */
    static write(context, area) {
        for (const { text, x, y, width, advance } of area.lines) {
            if (!width) {
                PcbScene3dOutlineTextLine.write(
                    context,
                    text,
                    x - area.x,
                    y - area.y,
                    advance
                )
                continue
            }
            // Pairs of letters are not moved together. Browsers that cannot do
            // without it, or that lack the font, still fill the stated width.
            PcbScene3dOutlineTextLine.keepPairsApart(context)
            const measured = context.measureText(text)
            const left = -(measured.actualBoundingBoxLeft || 0)
            const visible =
                (measured.actualBoundingBoxRight ?? measured.width) - left
            context.save()
            context.translate(x - area.x, y - area.y)
            context.scale(visible > 0 ? width / visible : 1, 1)
            context.fillText(text, -left, 0)
            context.restore()
        }
    }

    /**
     * Reads the area that a scene states.
     * @param {any} area Stated area.
     * @returns {PcbScene3dInvertedArea | null} Nothing when a part is missing.
     */
    static #stated(area) {
        const { x, y, width, height, fontSize, lines } = area ?? {}
        const isComplete =
            [x, y, width, height, fontSize].every(Number.isFinite) &&
            Math.min(width, height, fontSize) > 0 &&
            Array.isArray(lines)

        return isComplete
            ? {
                  x,
                  y,
                  width,
                  height,
                  fontSize,
                  lines: lines.filter(
                      (line) =>
                          [line?.x, line?.y, line?.width].every(
                              Number.isFinite
                          ) && line.width > 0
                  )
              }
            : null
    }

    /**
     * Lays out a text in a rectangle with a size of its own. The place of the
     * text is the lower left corner, from which a rectangle grows that is too
     * small. The letters stand at one of nine points and keep their distance
     * from an edge that they are aligned to.
     * @param {object} text Inverted text.
     * @param {PcbScene3dMeasuredLines} measured Measured lines.
     * @returns {{ width: number, height: number, left: number, baseline: number, anchorX: number, anchorY: number, column: number } | null} Nothing for a text without such a rectangle.
     */
    static #ownRectangle(text, measured) {
        const size = [text.textboxRectWidth, text.textboxRectHeight].map(Number)
        if (
            !text.useInvertedRectangle ||
            !size.every((length) => Number.isFinite(length) && length > 0)
        ) {
            return null
        }

        const width = Math.max(size[0], measured.width)
        const height = Math.max(size[1], measured.height)
        const stated = Number(text.textboxRectJustification)
        const point = stated >= 1 && stated <= 9 ? stated : DEFAULT_POINT
        const column = Math.floor((point - 1) / 3)
        const row = (point - 1) % 3
        const place = (part, room) => {
            const inset = Math.min(Math.max(text.textOffsetMil || 0, 0), room)
            return part === 1 ? room / 2 : part === 0 ? inset : room - inset
        }

        return {
            width,
            height,
            left: place(column, width - measured.width),
            baseline: place(row, height - measured.height) + measured.ascent,
            anchorX: 0,
            anchorY: height,
            column
        }
    }

    /**
     * Lays an area around the letters of a text.
     * @param {object} text Inverted text.
     * @param {PcbScene3dMeasuredLines} measured Measured lines.
     * @param {number} margin Room around the letters.
     * @returns {{ width: number, height: number, left: number, baseline: number, anchorX: number, anchorY: number, column: number }}
     */
    static #surrounding(text, measured, margin) {
        const width = Math.max(measured.width, 1) + margin * 2
        const height = Math.max(measured.height, 1) + margin * 2
        const baseline = margin + measured.ascent

        return {
            width,
            height,
            left: margin,
            baseline,
            ...PcbScene3dOutlineTextAlignment.anchor(
                text,
                { width, height, margin },
                margin,
                baseline
            ),
            column: PcbScene3dOutlineTextAlignment.column(text)
        }
    }
}
