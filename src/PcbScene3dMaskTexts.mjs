import { PcbAssemblyTextMeshBuilder } from './PcbAssemblyTextMeshBuilder.mjs'
import { PcbScene3dTrueTypeTextFactory } from './PcbScene3dTrueTypeTextFactory.mjs'

const NEAR_MIL = 1
const NEAR_DEGREES = 0.01

/**
 * Opens the solder mask where a board writes into it. Its letters are free of
 * mask, as all that is drawn on such a layer.
 *
 * @typedef {import('./PcbScene3dDrawnMaskOpenings.mjs').MaskOpening} MaskOpening
 */
export class PcbScene3dMaskTexts {
    /** @type {WeakMap<object, MaskOpening[]>} */
    static #letters = new WeakMap()

    /**
     * Replaces the texts of the mask layers of a detail by what they open.
     * @param {object} detail Scene detail with `maskTexts`.
     * @returns {object} Detail without them.
     */
    static open({ maskTexts, ...detail }) {
        const bare = new Map()
        const written = maskTexts.filter((text) => {
            const copies = PcbScene3dMaskTexts.#copies(text, detail.copperTexts)
            for (const copy of copies) {
                bare.set(copy, { ...copy, solderMaskOpening: true })
            }
            return !copies.length
        })

        return {
            ...detail,
            ...(bare.size && {
                copperTexts: detail.copperTexts.map(
                    (text) => bare.get(text) || text
                )
            }),
            maskOpenings: [
                ...(detail.maskOpenings || []),
                ...written.flatMap(PcbScene3dMaskTexts.#lettersOf)
            ]
        }
    }

    /**
     * Finds the same text in the copper below. Only the browser knows the
     * letters of an outline font, so such a copper text shows as a whole.
     * @param {object} text Text of a mask layer.
     * @param {object[]} [copperTexts] Copper texts.
     * @returns {object[]}
     */
    static #copies(text, copperTexts = []) {
        if (
            text.letterOutlines ||
            !PcbScene3dTrueTypeTextFactory.isTrueTypeText(text)
        ) {
            return []
        }
        const near = (left, right, distance) =>
            Math.abs(Number(left || 0) - Number(right || 0)) <= distance
        const turn = (copy) =>
            Math.abs(Number(copy.rotation || 0) - Number(text.rotation || 0)) %
            360

        return copperTexts.filter(
            (copy) =>
                copy.side === text.side &&
                copy.value === text.value &&
                PcbScene3dTrueTypeTextFactory.isTrueTypeText(copy) &&
                copy.fontName === text.fontName &&
                ['isBold', 'isItalic', 'isInverted', 'mirrored'].every(
                    (field) => Boolean(copy[field]) === Boolean(text[field])
                ) &&
                copy.hAlign === text.hAlign &&
                copy.vAlign === text.vAlign &&
                ['x', 'y', 'sizeX', 'sizeY'].every((field) =>
                    near(copy[field], text[field], NEAR_MIL)
                ) &&
                Math.min(turn(copy), 360 - turn(copy)) <= NEAR_DEGREES
        )
    }

    /**
     * Resolves the letters of one text.
     * @param {object} text Text of a mask layer, which does not change any more.
     * @returns {MaskOpening[]} Openings, one per connected shape.
     */
    static #lettersOf(text) {
        let letters = PcbScene3dMaskTexts.#letters.get(text)
        if (!letters) {
            const shapes =
                text.letterOutlines ||
                PcbAssemblyTextMeshBuilder.shapes(text).map((rings) =>
                    rings.map((ring) => ring.map(([x, y]) => ({ x, y })))
                )
            letters = shapes.map(([points, ...holes]) => ({
                side: text.side,
                points,
                holes,
                isFilled: true,
                width: 0
            }))
            PcbScene3dMaskTexts.#letters.set(text, letters)
        }
        return letters
    }
}
