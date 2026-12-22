/**
 * Resolves how a text in an outline font lies around its anchor.
 */
export class PcbScene3dOutlineTextAlignment {
    /**
     * Resolves where the anchor of a text lies on its plane. A text starts on
     * its first baseline, unless it states another alignment.
     * @param {object} text Text primitive.
     * @param {{ width: number, height: number, margin: number }} plane Size of the plane and margin around the letters.
     * @param {number} baselineX Start of the letters.
     * @param {number} baselineY First baseline.
     * @returns {{ anchorX: number, anchorY: number }}
     */
    static anchor(text, plane, baselineX, baselineY) {
        const column = PcbScene3dOutlineTextAlignment.column(text)

        return {
            anchorX: [baselineX, plane.width / 2, plane.width - plane.margin][
                column
            ],
            anchorY:
                text?.vAlign === 'center'
                    ? plane.height / 2
                    : text?.vAlign === 'top'
                      ? plane.margin
                      : baselineY
        }
    }

    /**
     * Resolves how far a line moves in, so that lines of different widths have
     * the alignment of their text.
     * @param {object} text Text primitive.
     * @param {number} width Width of the widest line.
     * @param {number} lineWidth Width of the line.
     * @returns {number}
     */
    static indent(text, width, lineWidth) {
        const column = PcbScene3dOutlineTextAlignment.column(text)

        return column === 0 ? 0 : ((width - lineWidth) * column) / 2
    }

    /**
     * Resolves the horizontal alignment.
     * @param {object} text Text primitive.
     * @returns {0 | 1 | 2} Left, center, or right.
     */
    static column(text) {
        return text?.hAlign === 'center' ? 1 : text?.hAlign === 'right' ? 2 : 0
    }
}
