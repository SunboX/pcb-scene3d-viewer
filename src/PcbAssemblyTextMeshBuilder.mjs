import polygonClipping from 'polygon-clipping'
import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbScene3dCopperTextFactory } from './PcbScene3dCopperTextFactory.mjs'
import { PcbScene3dStrokeFont } from './PcbScene3dStrokeFont.mjs'
import { PcbScene3dTrueTypeTextFactory } from './PcbScene3dTrueTypeTextFactory.mjs'

const CAP_SEGMENTS = 4

// Proportions of Arial in units of its em, the font of most outline texts.
const OUTLINE_CAP_HEIGHT = 0.716
const OUTLINE_DIGIT_ADVANCE = 0.556
const OUTLINE_DESCENT = 0.212
const OUTLINE_DESCENDERS = /[gjpqy,;()[\]{}|@$_Q]/u
const OUTLINE_LINE_HEIGHT = 1.16
const OUTLINE_STEM = 0.09
const OUTLINE_BOLD_STEM = 0.14

/**
 * Builds the bodies of board texts for assembly exports.
 *
 * Texts have the strokes and the place they have in the 3D view. Outline fonts
 * are not available as shapes, so their texts are written in the stroke font at
 * the size of the outline font.
 */
export class PcbAssemblyTextMeshBuilder {
    /**
     * Builds one text. Every connected shape becomes a body of its own.
     * @param {string} name Mesh name.
     * @param {object} text Text primitive of the scene.
     * @param {number} z Center of the text on the Z axis in mils.
     * @param {number} thickness Thickness in mils.
     * @param {number[]} color Mesh color.
     * @param {Pick<import('./PcbAssemblyOpenings.mjs').PcbAssemblyOpenings, 'cut'>} openings Cutter for the board face.
     * @returns {object[]}
     */
    static build(name, text, z, thickness, color, openings) {
        const shapes = openings.cut(
            PcbAssemblyTextMeshBuilder.#shapes(text).map(
                ([outer, ...holes]) => ({ outer, holes })
            )
        )

        return shapes
            .map(({ outer, holes }, index) =>
                PcbAssemblyMeshUtils.triangulatedPrism(
                    shapes.length > 1 ? name + '-island-' + (index + 1) : name,
                    outer,
                    holes,
                    z,
                    thickness,
                    color
                )
            )
            .filter(Boolean)
    }

    /**
     * Resolves the connected shapes of one text.
     * @param {object} text Text primitive of the scene.
     * @returns {number[][][][]} Outer loop and holes of every shape.
     */
    static #shapes(text) {
        if (!PcbScene3dTrueTypeTextFactory.isTrueTypeText(text)) {
            return PcbAssemblyTextMeshBuilder.#union(
                PcbAssemblyTextMeshBuilder.#strokePolygons(text)
            )
        }

        const outline = PcbAssemblyTextMeshBuilder.#outlineText(text)
        const letters = PcbAssemblyTextMeshBuilder.#union(
            PcbAssemblyTextMeshBuilder.#strokePolygons(outline)
        )
        if (!text.isInverted) return letters

        const plate = PcbAssemblyTextMeshBuilder.#plate(text, outline)
        try {
            return letters.length
                ? polygonClipping.difference(plate, letters)
                : [plate]
        } catch {
            return [plate]
        }
    }

    /**
     * Builds the outline of every stroke of one text.
     * @param {object} text Text primitive.
     * @returns {number[][][][]}
     */
    static #strokePolygons(text) {
        const { strokes, width } = PcbScene3dCopperTextFactory.strokeLines(text)

        return strokes.flatMap((stroke) =>
            stroke
                .slice(stroke.length > 1 ? 1 : 0)
                .map((end, index) => [
                    PcbAssemblyMeshUtils.capsulePoints(
                        stroke[index].x,
                        stroke[index].y,
                        end.x,
                        end.y,
                        width / 2,
                        CAP_SEGMENTS
                    )
                ])
        )
    }

    /**
     * Joins overlapping stroke outlines, so that letters are single bodies.
     * @param {number[][][][]} polygons Stroke outlines.
     * @returns {number[][][][]} The outlines themselves if they cannot be joined.
     */
    static #union(polygons) {
        if (polygons.length < 2) return polygons
        try {
            return polygonClipping.union(...polygons)
        } catch {
            return polygons
        }
    }

    /**
     * States an outline text as a stroke text of the same size.
     * @param {object} text Outline text.
     * @returns {object}
     */
    static #outlineText(text) {
        const em = PcbScene3dTrueTypeTextFactory.emSize(text)
        const value = String(text.value ?? text.text ?? '').replaceAll('\r', '')

        return {
            ...text,
            value,
            sizeY: em * OUTLINE_CAP_HEIGHT,
            sizeX:
                (em * OUTLINE_DIGIT_ADVANCE) /
                PcbScene3dStrokeFont.measureLine('0', 1),
            thickness: em * (text.isBold ? OUTLINE_BOLD_STEM : OUTLINE_STEM),
            hAlign: ['center', 'right'].includes(text.hAlign)
                ? text.hAlign
                : 'left',
            vAlign: ['center', 'top'].includes(text.vAlign)
                ? text.vAlign
                : 'baseline',
            lineSpacing:
                PcbAssemblyTextMeshBuilder.#glyphHeight(value, em) *
                OUTLINE_LINE_HEIGHT,
            strokeSpanMil: undefined
        }
    }

    /**
     * Resolves how high the letters of an outline text are.
     * @param {string} value Text.
     * @param {number} em Size of the font em.
     * @returns {number}
     */
    static #glyphHeight(value, em) {
        return (
            em *
            (OUTLINE_CAP_HEIGHT +
                (OUTLINE_DESCENDERS.test(value) ? OUTLINE_DESCENT : 0))
        )
    }

    /**
     * Builds the filled rectangle around an inverted text.
     * @param {object} text Outline text.
     * @param {object} outline The same text, stated as a stroke text.
     * @returns {number[][][]}
     */
    static #plate(text, outline) {
        const lines = outline.value.split('\n')
        const { width, height, anchorX, anchorY } =
            PcbScene3dTrueTypeTextFactory.invertedPlate(text, {
                width: Math.max(
                    ...lines.map((line) =>
                        PcbScene3dStrokeFont.measureLine(line, outline.sizeX)
                    )
                ),
                height:
                    outline.lineSpacing / OUTLINE_LINE_HEIGHT +
                    outline.lineSpacing * (lines.length - 1),
                ascent: outline.sizeY
            })
        const left = Number(text.x || 0) - anchorX
        const top = Number(text.y || 0) - anchorY

        return [
            [
                [left, top],
                [left + width, top],
                [left + width, top + height],
                [left, top + height]
            ].map(([x, y]) => {
                const point = PcbScene3dCopperTextFactory.placePoint(text, {
                    x,
                    y
                })
                return [point.x, point.y]
            })
        ]
    }
}
