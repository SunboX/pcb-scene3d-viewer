import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dTrueTypeTextFactory } from '../src/PcbScene3dTrueTypeTextFactory.mjs'

/** Pixels of a picture per mil. */
const PICTURE_SCALE = 2
/** Widths of the letters of the fake font in parts of its size. */
const WIDTHS = { A: 0.7, V: 0.7, f: 0.3, i: 0.2, ' ': 0.3 }
/** Width of all letters that are not listed. */
const OTHER_WIDTH = 0.5

/** @typedef {{ text: string, left: number, right: number, baseline: number }} WrittenLine */

/**
 * Replaces the document of the browser by one with a font that moves `AV` and
 * `VA` together, writes `fi` as a single narrow sign, and joins Arabic letters.
 * Marks above letters have no width.
 * @param {import('node:test').TestContext} t Test context.
 * @param {{ canKeepApart?: boolean }} [options] Whether the browser can do without moving pairs.
 * @returns {{ lines: WrittenLine[], measured: string[] }} Edges and baselines of written lines in mils, and every measured string.
 */
function writeWithPairs(t, { canKeepApart = true } = {}) {
    const lines = []
    const measured = []
    const kept = []
    let place = { x: 0, y: 0, scaleX: 1, scaleY: 1 }
    let kerning = 'auto'
    const context = {
        font: '',
        measureText(text) {
            measured.push(text)
            const size = Number(/([\d.]+)px/u.exec(context.font)[1])
            const count = (pattern) => (text.match(pattern) || []).length
            const letters = [...text.replace(/\p{M}/gu, '')].reduce(
                (sum, letter) => sum + (WIDTHS[letter] ?? OTHER_WIDTH),
                0
            )
            const pairs =
                kerning === 'none' ? 0 : count(/A(?=V)|V(?=A)/gu) * 0.1
            const joined = count(/\p{Script=Arabic}(?=\p{Script=Arabic})/gu)
            return {
                width:
                    (letters - pairs - count(/fi/gu) * 0.05 - joined * 0.2) *
                    size,
                actualBoundingBoxAscent: size * 0.7,
                actualBoundingBoxDescent: size * 0.2
            }
        },
        save: () => kept.push([place, kerning]),
        restore: () => ([place, kerning] = kept.pop()),
        setTransform(scaleX, _b, _c, scaleY, x, y) {
            place = { x, y, scaleX, scaleY }
        },
        translate(x, y) {
            place = {
                ...place,
                x: place.x + x * place.scaleX,
                y: place.y + y * place.scaleY
            }
        },
        scale(x, y) {
            place = {
                ...place,
                scaleX: place.scaleX * x,
                scaleY: place.scaleY * y
            }
        },
        fillRect() {},
        fillText(text, x, y) {
            const across = (value) =>
                (place.x + value * place.scaleX) / PICTURE_SCALE
            lines.push({
                text,
                left: across(x),
                right: across(x + context.measureText(text).width),
                baseline: (place.y + y * place.scaleY) / PICTURE_SCALE
            })
        }
    }
    Object.defineProperty(context, 'fontKerning', {
        get: () => kerning,
        // Some browsers do not know this setting.
        set: (value) => {
            if (canKeepApart) kerning = value
        }
    })
    const before = globalThis.document
    globalThis.document = {
        createElement: () => ({ getContext: () => context })
    }
    t.after(() => {
        if (before === undefined) delete globalThis.document
        else globalThis.document = before
    })
    return { lines, measured }
}

/**
 * Builds one text, 100 mils in size, and finds its lines on the board.
 * @param {WrittenLine[]} lines Written lines, which are replaced.
 * @param {string} value Characters.
 * @param {object} [changes] Other fields of the text.
 * @returns {{ left: number, right: number, width: number }[]} Edges of the lines, counted from the place of the text.
 */
function show(lines, value, changes = {}) {
    lines.length = 0
    const group = PcbScene3dTrueTypeTextFactory.buildGroup(
        THREE,
        [
            {
                value,
                x: 0,
                y: 0,
                sizeX: 100,
                fontType: 1,
                trueTypeFontScale: 1,
                ...changes
            }
        ],
        30,
        (x, y) => ({ x, y })
    )
    const { geometry } = group.children[0]
    geometry.computeBoundingBox()
    const start = geometry.boundingBox.min.x

    return lines.map(({ left, right }) => ({
        left: start + left,
        right: start + right,
        width: right - left
    }))
}

/**
 * Compares lengths up to rounding.
 * @param {number[]} actual Lengths in mils.
 * @param {number[]} expected Lengths in mils.
 * @returns {void}
 */
function assertClose(actual, expected) {
    assert.equal(actual.length, expected.length)
    actual.forEach((value, index) =>
        assert.ok(
            Math.abs(value - expected[index]) < 0.05,
            `${actual} instead of ${expected}`
        )
    )
}

for (const [name, canKeepApart] of [
    ['browsers', true],
    ['browsers that always move pairs together', false]
]) {
    test(`letters follow each other by their own widths in ${name}`, (t) => {
        const { lines } = writeWithPairs(t, { canKeepApart })

        assertClose(
            ['AVA', 'fig', 'A VA', 'HHH'].map(
                (value) => show(lines, value)[0].width
            ),
            [210, 100, 240, 150]
        )
    })

    test(`every line keeps its alignment in ${name}`, (t) => {
        const { lines } = writeWithPairs(t, { canKeepApart })
        const edges = (hAlign) =>
            show(lines, 'AVAV\nHH', { hAlign }).flatMap(({ left, right }) => [
                left,
                right
            ])

        assertClose(edges('left'), [0, 280, 0, 100])
        assertClose(edges('center'), [-140, 140, -50, 50])
        assertClose(edges('right'), [-280, 0, -100, 0])
    })

    test(`an area around measured letters fits them in ${name}`, (t) => {
        const { lines } = writeWithPairs(t, { canKeepApart })
        const [line] = show(lines, 'AVA', {
            isInverted: true,
            marginBorderWidth: 20
        })

        assertClose([line.left, line.right], [0, 210])
    })
}

test('marks stay on their letters and joined letters stay together', (t) => {
    const { lines, measured } = writeWithPairs(t)

    assertClose([show(lines, 'A\u0308V')[0].width], [140])
    assert.ok(!measured.includes('\u0308'))

    measured.length = 0
    // Two joined letters are narrower than two single ones.
    assertClose([show(lines, '\u0628\u0628')[0].width], [80])
    assert.ok(!measured.includes('\u0628'))
})

test('a letter is measured once for all texts of a font', (t) => {
    const { lines, measured } = writeWithPairs(t)
    show(lines, 'HAHAHAHA')

    assert.equal(measured.filter((value) => value === 'H').length, 1)
    // Another size is another font.
    assertClose([show(lines, 'HA', { sizeX: 50 })[0].width], [60])
})
